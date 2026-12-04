#include <cstdio>
#include <cstdlib>
#include <exception>
#include <memory>
#include <optional>
#include <string>

#include <swimming/bridge/bridge.hpp>
#include <swimming/bridge/loader.hpp>
#include <swimming/js/quickjs.hpp>
#ifdef SWIMMING_PLATFORM_WIN32
#include <swimming/platform/win32.hpp>
#endif

namespace {

/// The platform module compiled in for this operating system, or null.
std::unique_ptr<swimming::platform::Platform> createPlatform() {
#ifdef SWIMMING_PLATFORM_WIN32
    return swimming::platform::createWin32Platform();
#else
    return nullptr;
#endif
}

int dimension(const char* text, int fallback) {
    const long value = std::strtol(text, nullptr, 10);
    return value >= 1 && value <= 16384 ? static_cast<int>(value) : fallback;
}

}  // namespace

int main(int argc, char** argv) {
    std::optional<std::string> source, out;
    swimming::platform::WindowOptions window;
    for (int i = 1; i < argc; ++i) {
        const std::string argument = argv[i];
        const bool hasValue = i + 1 < argc;
        if (argument == "--out" && hasValue) out = argv[++i];
        else if (argument == "--width" && hasValue) window.width = dimension(argv[++i], window.width);
        else if (argument == "--height" && hasValue) window.height = dimension(argv[++i], window.height);
        else source = argument;
    }
    if (!source) {
        std::fputs("usage: swimming <bundle.js|index.html|URL> [--out frame.png] [--width N] [--height N]\n", stderr);
        return 2;
    }

    try {
        swimming::bridge::Bridge bridge(swimming::js::createQuickJsEngine(), static_cast<float>(window.width),
                                        static_cast<float>(window.height));
        swimming::bridge::runSource(bridge, *source);
        if (out) {
            bridge.render().savePng(*out);
            return 0;
        }
        const auto platform = createPlatform();
        if (!platform) {
            std::fputs("no platform module for this operating system yet; use --out\n", stderr);
            return 1;
        }
        return platform->run(bridge, window);
    } catch (const std::exception& error) {
        std::fprintf(stderr, "swimming: %s\n", error.what());
        return 1;
    }
}
