{
  pkgs,
  repoDir,
  ...
}:
let
  repository = "${baseNameOf (dirOf repoDir)}/${baseNameOf repoDir}";
  # Pin the workflow helper to the applied revision, even during a branch switch.
  command = pkgs.writeShellScript "review-lab" ''
    set -eu
    export PATH="${
      pkgs.lib.makeBinPath [
        pkgs.gh
        pkgs.ffmpeg
      ]
    }:$HOME/.local/share/mise/shims:/usr/bin:/bin:/usr/sbin:/sbin"
    cd "$HOME"
    exec node ${../review-lab}/main.mjs ${pkgs.lib.escapeShellArg repository} \
      ${pkgs.lib.escapeShellArg "${repoDir}/.agent/review-lab"} "$@"
  '';
  workflow =
    builtins.replaceStrings
      [ "@repository@" "@project@" "@command@" ]
      [ (builtins.toJSON repository) (builtins.toJSON repoDir) (builtins.toJSON "${command}") ]
      (builtins.readFile ../review-lab/workflow.ts);
in
{
  home.file.".t3/workflows/pr-review-lab.ts".source = pkgs.writeText "pr-review-lab.ts" workflow;
}
