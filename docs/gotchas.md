# Gotchas

- **MD5:** WebCrypto has no MD5, so Subsonic tokens use `node:crypto` through
  the `nodejs_compat` flag.
- **Install scripts:** npm asks before running a package's install script. The
  allowed ones are recorded in `package.json` under `allowScripts`, including
  workerd and esbuild, which download their binaries. A new version of either
  needs `npm install-scripts approve <pkg>`.
- **Node runs the scripts by stripping types,** so `tsconfig.json` sets
  `erasableSyntaxOnly`: no parameter properties, enums or namespaces.
