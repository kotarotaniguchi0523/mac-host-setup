{
  lib,
  stdenvNoCC,
  fetchurl,
  installShellFiles,
  codex,
}:
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "codex";
  version = "0.180.0";
  src = fetchurl {
    url = "https://github.com/openai/codex/releases/download/rust-v${finalAttrs.version}/codex-package-aarch64-apple-darwin.tar.gz";
    sha256 = "5f97f7d00c22de7823bfd2da5561a0f76c444749b7b0917fd6ffaa33831934b1";
  };
  sourceRoot = ".";
  nativeBuildInputs = [ installShellFiles ];
  dontConfigure = true;
  dontBuild = true;
  dontFixup = true; # Preserve the upstream Mach-O signatures.
  installPhase = ''
    runHook preInstall
    mkdir -p "$out/libexec/codex" "$out/bin"
    cp -R bin codex-package.json codex-path codex-resources "$out/libexec/codex/"
    for exe in bin/*; do
      ln -s "$out/libexec/codex/$exe" "$out/$exe"
    done
    # The nixpkgs package also exposes this standalone utility.
    ln -s ${codex}/bin/logs_client "$out/bin/logs_client"
    installShellCompletion --cmd codex \
      --bash <("$out/bin/codex" completion bash) \
      --fish <("$out/bin/codex" completion fish) \
      --zsh <("$out/bin/codex" completion zsh)
    runHook postInstall
  '';
  meta = {
    inherit (codex.meta) description homepage license;
    mainProgram = "codex";
    platforms = [ "aarch64-darwin" ];
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
  };
})
