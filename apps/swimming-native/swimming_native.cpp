// C ABI over Swimming for hosts that bring their own JavaScript runtime (packages/swimming-deno
// loads it through Deno FFI). No JavaScript engine is linked in.
//
// The host calls these functions from its JavaScript thread. The window runs on a thread of its
// own, so the host's event loop keeps running; input comes back through swm_wait_event.
#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <cstring>
#include <deque>
#include <exception>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <stdexcept>
#include <string>
#include <string_view>
#include <thread>

#include <swimming/core/engine.hpp>
#include <swimming/platform/platform.hpp>
#include <swimming/render/pixmap.hpp>
#ifdef SWIMMING_PLATFORM_WIN32
#include <windows.h>

#include <swimming/platform/win32.hpp>
#endif

#ifdef _WIN32
#define SWM_API extern "C" __declspec(dllexport)
#else
#define SWM_API extern "C" __attribute__((visibility("default")))
#endif

namespace {

using swimming::platform::PointerEvent;
namespace core = swimming::core;
namespace render = swimming::render;

// Event kinds; keep in step with packages/swimming-deno/ffi.ts.
enum Kind : int { kNone = 0, kClick = 1, kMouseDown = 2, kMouseUp = 3, kResize = 4, kClosed = 5 };

struct Event {
    Kind kind;
    double target, x, y;  // x and y are the new size for kResize
};

class App final : public swimming::platform::Host {
public:
    App(float width, float height) { engine.computeLayout(width, height); }

    std::mutex mutex;  // guards everything below
    std::condition_variable changed;
    core::SwimmingEngine engine;
    std::deque<Event> events;
    std::string windowError;
    bool windowRunning = false;
    unsigned long windowThread = 0;

    void push(const Event& event) {  // the caller holds `mutex`
        if (event.kind == kResize && !events.empty() && events.back().kind == kResize) events.back() = event;
        else if (events.size() < 1024 || event.kind == kClosed) events.push_back(event);
        changed.notify_all();
    }

    /// Hit-tests and queues the event for the JavaScript handlers.
    void pointer(Kind kind, float x, float y) {  // the caller holds `mutex`
        if (const auto target = engine.hitTest(x, y)) push({kind, static_cast<double>(*target), x, y});
    }

    void onResize(float width, float height) noexcept override {
        guarded([&] {
            width = std::max(width, 1.0f);
            height = std::max(height, 1.0f);
            if (width == engine.width() && height == engine.height()) return;
            engine.computeLayout(width, height);
            push({kResize, 0, width, height});
        });
    }

    void onTick(std::uint32_t) noexcept override {}  // the host runtime has its own timers

    void onPointer(PointerEvent event, float x, float y) noexcept override {
        guarded([&] {
            pointer(event == PointerEvent::Click       ? kClick
                    : event == PointerEvent::MouseDown ? kMouseDown
                                                       : kMouseUp,
                    x, y);
        });
    }

    void onPaint(render::Canvas& canvas) noexcept override {
        guarded([&] { render::paint(*engine.layout(), canvas); });
    }

    std::uint64_t revision() const noexcept override {
        std::lock_guard<std::mutex> lock(const_cast<std::mutex&>(mutex));
        return engine.revision();
    }

private:
    template <class F>
    void guarded(F&& f) noexcept {
        try {
            std::lock_guard<std::mutex> lock(mutex);
            f();
        } catch (const std::exception&) {  // must not unwind into native callbacks
        }
    }
};

// Handles are ids into this registry, so a call racing swm_destroy cannot touch freed memory.
std::mutex registryMutex;
std::map<std::uint32_t, std::shared_ptr<App>> apps;
std::uint32_t nextHandle = 1;
// A platform runs once per process: shore-backend-wtl terminates its ATL module when its message
// loop ends, and opening another window afterwards crashes.
std::atomic<bool> windowUsed{false};
thread_local std::string lastError;

std::shared_ptr<App> find(std::uint32_t handle) {
    std::lock_guard<std::mutex> lock(registryMutex);
    const auto it = apps.find(handle);
    if (it == apps.end()) throw std::runtime_error("unknown Swimming app handle");
    return it->second;
}

/// Runs `f` on the locked app; returns `failure` and records the message if it throws.
template <class R, class F>
R withApp(std::uint32_t handle, R failure, F&& f) noexcept {
    try {
        const auto app = find(handle);
        std::lock_guard<std::mutex> lock(app->mutex);
        return f(*app);
    } catch (const std::exception& error) {
        lastError = error.what();
        return failure;
    }
}

std::string_view text(const char* data, std::uint32_t size) {
    return data && size ? std::string_view(data, size) : std::string_view();
}

std::uint64_t toId(double n) {
    if (!(n > 0)) return 0;
    if (n >= 9007199254740992.0) return UINT64_MAX;
    return static_cast<std::uint64_t>(n);
}

std::uint32_t copyOut(const std::string& message, char* out, std::uint32_t capacity) {
    const auto size = static_cast<std::uint32_t>(std::min<std::size_t>(message.size(), capacity));
    if (out && size) std::memcpy(out, message.data(), size);
    return size;
}

std::unique_ptr<swimming::platform::Platform> createPlatform() {
#ifdef SWIMMING_PLATFORM_WIN32
    return swimming::platform::createWin32Platform();
#else
    return nullptr;
#endif
}

/// Asks the window to close and waits until its thread has left the message loop.
void closeWindow(App& app) {
    std::unique_lock<std::mutex> lock(app.mutex);
#ifdef SWIMMING_PLATFORM_WIN32
    // The window may not exist yet right after opening, so keep asking.
    for (int attempt = 0; attempt < 250 && app.windowRunning; ++attempt) {
        if (app.windowThread) {
            EnumThreadWindows(
                app.windowThread,
                [](HWND window, LPARAM) -> BOOL {
                    if (IsWindowVisible(window)) PostMessageW(window, WM_CLOSE, 0, 0);
                    return TRUE;
                },
                0);
        }
        app.changed.wait_for(lock, std::chrono::milliseconds(20), [&] { return !app.windowRunning; });
    }
#else
    (void)lock;
#endif
}

}  // namespace

SWM_API std::uint32_t swm_last_error(char* out, std::uint32_t capacity) { return copyOut(lastError, out, capacity); }

SWM_API std::uint32_t swm_create(float width, float height) {
    try {
        auto app = std::make_shared<App>(std::max(width, 1.0f), std::max(height, 1.0f));
        std::lock_guard<std::mutex> lock(registryMutex);
        const std::uint32_t handle = nextHandle++;
        apps.emplace(handle, std::move(app));
        return handle;
    } catch (const std::exception& error) {
        lastError = error.what();
        return 0;
    }
}

SWM_API void swm_destroy(std::uint32_t handle) {
    try {
        const auto app = find(handle);
        closeWindow(*app);
        std::lock_guard<std::mutex> lock(registryMutex);
        apps.erase(handle);
    } catch (const std::exception& error) {
        lastError = error.what();
    }
}

SWM_API double swm_create_node(std::uint32_t handle, const char* tag, std::uint32_t tagSize, const char* style,
                               std::uint32_t styleSize, const char* props, std::uint32_t propsSize) {
    return withApp(handle, -1.0, [&](App& app) {
        return static_cast<double>(
            app.engine.createNode(text(tag, tagSize), text(style, styleSize), text(props, propsSize)));
    });
}

SWM_API double swm_create_text(std::uint32_t handle, const char* value, std::uint32_t size) {
    return withApp(handle, -1.0,
                   [&](App& app) { return static_cast<double>(app.engine.createText(text(value, size))); });
}

SWM_API int swm_set_text(std::uint32_t handle, double id, const char* value, std::uint32_t size) {
    return withApp(handle, -1, [&](App& app) {
        app.engine.setText(toId(id), text(value, size));
        return 0;
    });
}

SWM_API int swm_update_node(std::uint32_t handle, double id, const char* style, std::uint32_t styleSize,
                            const char* props, std::uint32_t propsSize) {
    return withApp(handle, -1, [&](App& app) {
        app.engine.updateNode(toId(id), text(style, styleSize), text(props, propsSize));
        return 0;
    });
}

SWM_API int swm_append_child(std::uint32_t handle, double parent, double child) {
    return withApp(handle, -1, [&](App& app) {
        app.engine.appendChild(toId(parent), toId(child));
        return 0;
    });
}

/// A negative `before` appends.
SWM_API int swm_insert_before(std::uint32_t handle, double parent, double child, double before) {
    return withApp(handle, -1, [&](App& app) {
        std::optional<std::uint64_t> anchor;
        if (before >= 0) anchor = toId(before);
        app.engine.insertBefore(toId(parent), toId(child), anchor);
        return 0;
    });
}

SWM_API int swm_remove_child(std::uint32_t handle, double parent, double child) {
    return withApp(handle, -1, [&](App& app) {
        app.engine.removeChild(toId(parent), toId(child));
        return 0;
    });
}

SWM_API int swm_commit(std::uint32_t handle) {
    return withApp(handle, -1, [&](App& app) {
        app.engine.computeLayout(app.engine.width(), app.engine.height());
        return 0;
    });
}

/// Queues an event as if the pointer had acted at (x, y); used for automation and tests.
SWM_API int swm_pointer(std::uint32_t handle, int kind, float x, float y) {
    return withApp(handle, -1, [&](App& app) {
        if (kind < kClick || kind > kMouseUp) throw std::invalid_argument("not a pointer event");
        app.pointer(static_cast<Kind>(kind), x, y);
        return 0;
    });
}

/// Software rendering of the current layout. Text glyphs are not rasterized.
SWM_API int swm_save_png(std::uint32_t handle, const char* path, std::uint32_t size) {
    return withApp(handle, -1, [&](App& app) {
        render::renderToPixmap(*app.engine.layout(), static_cast<int>(app.engine.width()),
                               static_cast<int>(app.engine.height()))
            .savePng(std::string(text(path, size)));
        return 0;
    });
}

/// Opens the window on a new thread and returns at once. A kClosed event follows when it ends.
SWM_API int swm_open_window(std::uint32_t handle, const char* title, std::uint32_t titleSize) {
    try {
        const auto app = find(handle);
        auto platform = createPlatform();
        if (!platform) throw std::runtime_error("no platform module for this operating system yet");
        swimming::platform::WindowOptions options;
        options.title = std::string(text(title, titleSize));
        {
            std::lock_guard<std::mutex> lock(app->mutex);
            if (app->windowRunning) throw std::runtime_error("the window is already open");
            options.width = static_cast<int>(app->engine.width());
            options.height = static_cast<int>(app->engine.height());
            if (windowUsed.exchange(true))
                throw std::runtime_error("only one native window can be opened per process");
            app->windowRunning = true;
            app->windowError.clear();
        }
        try {
            // The thread owns the app and the platform, so it can safely outlive the handle.
            std::thread([app, options, platform = std::shared_ptr<swimming::platform::Platform>(std::move(platform))] {
                std::string failure;
#ifdef SWIMMING_PLATFORM_WIN32
                {
                    std::lock_guard<std::mutex> lock(app->mutex);
                    app->windowThread = GetCurrentThreadId();
                }
#endif
                try {
                    platform->run(*app, options);
                } catch (const std::exception& error) {
                    failure = error.what();
                }
                std::lock_guard<std::mutex> lock(app->mutex);
                app->windowRunning = false;
                app->windowThread = 0;
                app->windowError = failure;
                app->push({kClosed, 0, 0, 0});
            }).detach();
        } catch (...) {
            std::lock_guard<std::mutex> lock(app->mutex);
            app->windowRunning = false;
            throw;
        }
        return 0;
    } catch (const std::exception& error) {
        lastError = error.what();
        return -1;
    }
}

SWM_API void swm_close_window(std::uint32_t handle) {
    try {
        closeWindow(*find(handle));
    } catch (const std::exception& error) {
        lastError = error.what();
    }
}

/// Why the window ended, if it failed.
SWM_API std::uint32_t swm_window_error(std::uint32_t handle, char* out, std::uint32_t capacity) {
    return withApp(handle, 0u, [&](App& app) { return copyOut(app.windowError, out, capacity); });
}

/// Waits up to `timeoutMs` for the next event and writes {target, x, y} to `out`.
/// Returns its kind, 0 on timeout, or -1 for an unknown handle.
SWM_API int swm_wait_event(std::uint32_t handle, std::uint32_t timeoutMs, double* out) {
    try {
        const auto app = find(handle);
        std::unique_lock<std::mutex> lock(app->mutex);
        if (!app->changed.wait_for(lock, std::chrono::milliseconds(timeoutMs), [&] { return !app->events.empty(); }))
            return kNone;
        const Event event = app->events.front();
        app->events.pop_front();
        if (out) {
            out[0] = event.target;
            out[1] = event.x;
            out[2] = event.y;
        }
        return event.kind;
    } catch (const std::exception& error) {
        lastError = error.what();
        return -1;
    }
}
