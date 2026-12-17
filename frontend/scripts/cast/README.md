# Rebuilding the characters

Only needed to change the cast or the clips. The results are committed in `public/cast/`.

1. In an empty folder outside the project: `npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp three`, and copy `build.mjs` into it.
2. Put `ktx` from https://github.com/KhronosGroup/KTX-Software (4.4) on your PATH.
3. Make a source folder with:
   - `high/`: the six `<Name>.high.glb` files named in `build.mjs`, from the rocketbox-threejs `high` release zip
   - `fbx/`: the clips named in `build.mjs`, as `f_<clip>.max.fbx` and `m_<clip>.max.fbx`, from `Assets/Animations` in microsoft/Microsoft-Rocketbox
4. `node build.mjs <source folder> <project>/frontend/public/cast` (add `clips` or `cast` to build only one part)
