# tok-ui Android host (NDK). Stage 1, not yet built with a
# real NDK -- see ../README.md proof status.
#
#   cmake -S hosts/android -B build-android \
#     -DCMAKE_TOOLCHAIN_FILE=$NDK/build/cmake/android.toolchain.cmake \
#     -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-24
#   cmake --build build-android
#
# Builds libtokui_host_android.a (the host, plain C). The
# demo .so additionally needs a libtokui object for aarch64
# Android, which Tok cannot emit yet (no aarch64-linux
# target); pass -DTOKUI_LIB_OBJ=/path/to/tokui_lib.o once it
# can, or link the host into any C app implementing
# render/event + tokui_android_entry().
cmake_minimum_required(VERSION 3.18)
project(tokui_android C)

add_library(tokui_host_android STATIC ../android_ndk.c)
target_include_directories(tokui_host_android PUBLIC ..)
target_compile_options(tokui_host_android PRIVATE -Wall -Wextra)
target_link_libraries(tokui_host_android PUBLIC android log)

if(TOKUI_LIB_OBJ)
  add_library(tokui_demo SHARED ../host_demo.c ${TOKUI_LIB_OBJ})
  target_link_libraries(tokui_demo PRIVATE tokui_host_android)
  # NativeActivity looks up ANativeActivity_onCreate in the
  # .so named by android.app.lib_name in the manifest.
else()
  message(STATUS
    "TOKUI_LIB_OBJ not set: building host library only. "
    "Demo needs a libtokui object for aarch64 Android "
    "(Tok aarch64-linux target does not exist yet).")
endif()
