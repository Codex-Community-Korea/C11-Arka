#!/bin/bash
# Run from the project root with Emscripten 3.1.6 and a clean whisper.cpp v1.5.4 checkout.
set -eu
src=$(realpath "${1:?provide whisper.cpp checkout path}")
test "$(git -C "$src" rev-parse HEAD)" = 0b9af32a8b3fa7e2ae5f15a9a08f5b10394993f5
root=$PWD
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
flags=(-O3 -msimd128 -fno-exceptions -DNDEBUG -D_GNU_SOURCE -I"$src")
for f in ggml ggml-alloc ggml-backend ggml-quants; do
  emcc "${flags[@]}" -std=c11 -c "$src/$f.c" -o "$f.o"
done
em++ "${flags[@]}" -std=c++17 -c "$src/whisper.cpp" -o whisper.o
em++ "${flags[@]}" -std=c++17 "$root/tools/recognize.cpp" *.o \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=67108864 -sTOTAL_STACK=8388608 -sFILESYSTEM=0 \
  -sEXPORTED_FUNCTIONS='["_open_model","_hear","_free","_malloc"]' -sEXPORTED_RUNTIME_METHODS='["ccall"]' \
  -sENVIRONMENT=worker -sMODULARIZE=1 -sEXPORT_NAME=TinySTT -o tiny.js
for ext in js wasm; do cp "tiny.$ext" "$root/static/vendor/whisper-tiny.$ext"; done
