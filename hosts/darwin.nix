{
  system,
  self,
  user,
  home,
  lib,
  pkgs,
  ...
}:
{
  # --- Nix itself (upstream Nix installed by tools/install-nix.sh) --------------------
  nix.settings = {
    experimental-features = [
      "nix-command"
      "flakes"
    ];
    substituters = [ "https://cache.nixos.org" ];
    trusted-public-keys = [ "cache.nixos.org-1:6NCHdD59X431o0gWypbMrAURkbJ16ZPMQFGspcDShjY=" ];
    require-sigs = true;
    accept-flake-config = false;
    sandbox = true;
    # Only root may add substituters / keys; normal users cannot widen trust.
    trusted-users = [ "root" ];
  };

  # Unfree packages are allowed by name only (AGENTS.md).
  nixpkgs.config.allowUnfreePredicate =
    pkg:
    builtins.elem (lib.getName pkg) [
      "docker-sbx" # Docker Sandboxes CLI (AUDIT.md)
      "1password-cli" # 1Password CLI (AUDIT.md)
      "antigravity-cli" # Antigravity CLI `agy` for T3 Code (AUDIT.md)
    ];

  # --- System --------------------------------------------------------------------------
  system.primaryUser = user;
  users.users.${user}.home = home;

  # 1Password CLI. The module installs `op` at /usr/local/bin/op: the 1Password app integration
  # (Touch ID, Shell Plugins) only works from that path. tools/check.sh verifies its signature.
  programs._1password.enable = true;
  # Backport NixOS/nixpkgs@357363d2a42fea24ce46ae5191bce8e15087996b until the lock catches up.
  programs._1password.package = lib.mkIf (pkgs._1password-cli.version == "2.43.0") (
    pkgs._1password-cli.overrideAttrs (
      finalAttrs: _: {
        version = "2.44.0";
        src = pkgs.fetchurl {
          url = "https://cache.agilebits.com/dist/1P/op2/pkg/v${finalAttrs.version}/op_apple_universal_v${finalAttrs.version}.pkg";
          hash = "sha256-O+0PmcDcK6fZlc8JfdiImz9WCe/vsbERMAvouDYBp1w=";
        };
      }
    )
  );

  # Homebrew is not used (AGENTS.md). nix-darwin's homebrew module stays disabled.
  homebrew.enable = false;

  system.configurationRevision = self.rev or self.dirtyRev or null;
  system.stateVersion = 6;
  nixpkgs.hostPlatform = system;
}
