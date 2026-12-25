{
  stdenvNoCC,
  fetchurl,
  lib,
  gh,
  ffmpeg,
}:
stdenvNoCC.mkDerivation rec {
  pname = "pr-review-lab";
  version = "0.188.0";
  src = fetchurl {
    url = "https://registry.npmjs.org/three/-/three-${version}.tgz";
    hash = "sha256-aoMeUBl05SiI6ZbvfwLdbk2WTkaXF/MXEkmhQEnYuNk=";
  };
  dontBuild = true;
  installPhase = ''
    mkdir -p "$out/bin" "$out/share/three" "$out/lib"
    cp build/three.{core,module}.js LICENSE "$out/share/three/"
    cp ${../review-lab/player}/* "$out/share/three/"
    cp ${../review-lab}/*.mjs "$out/lib/"
    cat > "$out/bin/pr-review-lab-internal" <<EOF
    #!/bin/bash
    set -eu
    export PATH="${
      lib.makeBinPath [
        gh
        ffmpeg
      ]
    }:\$HOME/.local/share/mise/shims:/usr/bin:/bin:/usr/sbin:/sbin:\$HOME/.local/bin"
    cd "\$HOME"
    exec node "$out/lib/main.mjs" "\$@"
    EOF
    chmod +x "$out/bin/pr-review-lab-internal"
  '';
}
