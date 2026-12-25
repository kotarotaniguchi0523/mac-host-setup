{
  pkgs,
  repoDir,
  lib,
  ...
}:
let
  lab = pkgs.callPackage ../pkgs/pr-review-lab.nix { };
  # The declared ghq checkout determines which public repository can be read.
  repository = "${baseNameOf (dirOf repoDir)}/${baseNameOf repoDir}";
  command = pkgs.writeShellScriptBin "pr-review-lab" ''
    exec ${lab}/bin/pr-review-lab-internal ${lib.escapeShellArg repository} \
      ${lib.escapeShellArg "${repoDir}/.agent/review-lab"} ${lab}/share/three "$@"
  '';
  workflow =
    builtins.replaceStrings
      [ "@repository@" "@project@" "@command@" ]
      [
        (builtins.toJSON repository)
        (builtins.toJSON repoDir)
        (builtins.toJSON "${command}/bin/pr-review-lab")
      ]
      (builtins.readFile ../review-lab/workflow.ts);
in
{
  home.packages = [ command ];
  home.file.".t3/workflows/pr-review-lab.ts".source = pkgs.writeText "pr-review-lab.ts" workflow;
  home.file.".local/share/three".source = "${lab}/share/three";
}
