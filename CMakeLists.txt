cmake_minimum_required(VERSION 3.25)
project(swimming VERSION 0.1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_FIND_PACKAGE_TARGETS_GLOBAL ON)

include(GNUInstallDirs)
include(CTest)

# ON: build the submodules as part of this project. OFF: use their installed packages (the vcpkg port).
option(SWIMMING_BUILD_MODULES "Build the Swimming modules from the submodules" ON)
option(SWIMMING_BUILD_NATIVE "Build the swimming_native shared library used by packages/swimming-deno" ON)
if(SWIMMING_BUILD_NATIVE)
  set(CMAKE_POSITION_INDEPENDENT_CODE ON)  # the static modules are linked into a shared library
endif()

set(_modules
  swimming-core
  swimming-render
  swimming-js
  swimming-js-quickjs
  swimming-platform
  swimming-bridge
  swimming-platform-shore
)
if(WIN32 AND MSVC)
  list(APPEND _modules swimming-platform-win32)
endif()

foreach(_module IN LISTS _modules)
  if(SWIMMING_BUILD_MODULES)
    if(NOT EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/${_module}/CMakeLists.txt")
      message(FATAL_ERROR "${_module} is missing; run: git submodule update --init")
    endif()
    add_subdirectory(${_module})
  else()
    find_package(${_module} CONFIG REQUIRED)
  endif()
endforeach()

add_executable(swimming apps/swimming/main.cpp)
target_link_libraries(swimming PRIVATE
  swimming-bridge::swimming-bridge
  swimming-js-quickjs::swimming-js-quickjs
)
if(WIN32 AND MSVC)
  target_link_libraries(swimming PRIVATE swimming-platform-win32::swimming-platform-win32)
  target_compile_definitions(swimming PRIVATE SWIMMING_PLATFORM_WIN32)
  target_link_options(swimming PRIVATE /STACK:8388608)
endif()

if(SWIMMING_BUILD_NATIVE)
  add_library(swimming_native SHARED apps/swimming-native/swimming_native.cpp)
  target_link_libraries(swimming_native PRIVATE
    swimming-core::swimming-core
    swimming-platform::swimming-platform
    swimming-render::swimming-render
  )
  if(WIN32 AND MSVC)
    target_link_libraries(swimming_native PRIVATE swimming-platform-win32::swimming-platform-win32)
    target_compile_definitions(swimming_native PRIVATE SWIMMING_PLATFORM_WIN32 NOMINMAX)
    target_compile_options(swimming_native PRIVATE /W4 /utf-8)
  endif()
  if(SWIMMING_BUILD_MODULES)
    # Copied next to the Deno package, where it is loaded from and embedded by `swimming desktop`.
    add_custom_command(TARGET swimming_native POST_BUILD
      COMMAND ${CMAKE_COMMAND} -E make_directory "${CMAKE_CURRENT_SOURCE_DIR}/packages/swimming-deno/native"
      COMMAND ${CMAKE_COMMAND} -E copy_if_different "$<TARGET_FILE:swimming_native>"
              "${CMAKE_CURRENT_SOURCE_DIR}/packages/swimming-deno/native/$<TARGET_FILE_NAME:swimming_native>"
      VERBATIM)
  endif()
  install(TARGETS swimming_native
    LIBRARY DESTINATION ${CMAKE_INSTALL_LIBDIR}
    RUNTIME DESTINATION ${CMAKE_INSTALL_BINDIR}
  )
endif()

install(TARGETS swimming RUNTIME DESTINATION ${CMAKE_INSTALL_BINDIR})
