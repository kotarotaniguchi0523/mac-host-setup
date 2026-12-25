# AUDIT — 入手元の判定記録

判定基準は `AGENTS.md`（検証レベル A–E。基本は Nix、mise が明確に上回れば mise）。
調査日: 2026-11-11。nixpkgs = `nixpkgs-unstable` @ `4fe25e12`（flake.lock）。mise 側は mise 2026.11.4（GitHub Attestation で検証した一時バイナリ）の `mise tool` で確認。

nixpkgs の `meta.sourceProvenance` が未設定のパッケージは、nixpkgs の規約によりソースからのビルド（fromSource）として扱う（= レベル B）。

## 基盤

| 対象 | 入手元 | 版（Pin） | 検証 | 根拠・既知の制限 |
|---|---|---|---|---|
| Nix 本体 | releases.nixos.org（upstream 公式 installer） | 2.35.6 | installer sha256 を `tools/install-nix.sh` に固定 + installer 内蔵の tarball sha256 | 2.35.x は `.asc`（GPG 署名）が公開されていないため、固定ハッシュは公式配布元からの TOFU。Hydra との照合は未実施（PLAN.md） |
| nixpkgs | GitHub `nixpkgs-unstable` | `flake.lock`（rev + narHash） | narHash | 2 日以上前の commit に固定（commit 日時で判定） |
| nix-darwin / home-manager | GitHub `master` | `flake.lock`（rev + narHash） | narHash | 同上 |

## Nix で入れるもの（`home/default.nix`）

| ツール | nixpkgs 版 | Nix | mise の Security | 判定 | 備考 |
|---|---|---|---|---|---|
| gh | 2.103.3 | B | checksum, github_attestations（A） | **Nix**（A vs B） | 暫定の `~/.local/bin/gh` は撤去する |
| mise | 2026.11.5（`pkgs/mise-bin.nix`） | **A**（公式リリースバイナリ。GitHub attestation + GPG 署名付き SHASUMS256 を `tools/ci/mise-bin-update.sh` で検証してから版と sha256 を固定、Nix が fetchurl で再検証） | —（自身） | **Nix（公式バイナリ）** | nixpkgs の `mise` は約 3 週間遅れ（nixpkgs 自体が未追従）のため置き換え（2026-11-12）。週次 `mise-bin.yml` が 2 日以上前の最新へ更新 PR |
| python | 3.15.0 (`python315`) | B | checksum, github_attestations（A） | **Nix**（A vs B） | Windows は 3.15.2。vulnix の結果で再判定（下記） |
| go | 1.27.3 (`go_1_27`) | B | checksum（C） | **Nix** | |
| rust | 1.99.0（rustc/cargo/clippy/rustfmt） | B | [none]（E） | **Nix** | Windows は rustup |
| rust-analyzer | 2026-11-02 | B | [none]（E） | **Nix** | Windows は winget |
| uv | 0.13.5 | B | checksum, github_attestations（A） | **Nix**（A vs B） | |
| gopls | 0.24.0 | B | — | **Nix** | |
| jq | 1.8.2 | B | checksum, github_attestations（A） | **Nix**（A vs B） | |
| jujutsu | 0.47.1 | B | checksum（C） | **Nix** | |
| nushell | 0.116.1 | B | checksum（C） | **Nix** | |
| betterleaks | 1.9.0 | B | checksum, cosign（A） | **Nix**（A vs B） | |
| rtk | 1.1.0 | B | checksum（C） | **Nix** | |
| apm（`apm-cli`） | 0.35.0 | B | github: checksum（C）。PyPI `apm-cli` は PEP 740 attestation 付きだが、uv / mise の導入時には検証されない（D） | **Nix** | Skills（`skills/apm.yml`）の配置に使う。CI も同じビルド（flake の `.#apm`）。最新 0.35.1 は公開 2 日未満（2026-11-12）。`apm self-update` / `apm update` は使わない（下記「Skills」） |
| ghq | 1.12.0 | B | checksum（C、`aqua:x-motemen/ghq`、sha1） | **Nix** | 上流の最新と同じ版（v1.12.0、公開 2026-11-03、2026-11-12 時点で 9 日） |
| pi | 1.5.0 (`pi-coding-agent`) | B | checksum（C） | **Nix** | 上流は同じ earendil-works/pi |
| agent-browser | 0.41.1 | B（fromSource） | npm | **Nix** | |
| lefthook | 2.2.2 | B | checksum, github_attestations（A） | **Nix**（A vs B） | sbx-setup の Git hooks（ホストで動く）。上流の最新と同じ版（2026-11-12） |
| 1Password CLI（`_1password-cli`、nix-darwin `programs._1password`） | 2.44.0（flake.lock の 2.43.0 に限り上書き） | C（AgileBits 公式 pkg を固定 hash で取得、unfree。cache.nixos.org に無くローカルでビルド） | vfox / aqua とも `[none]`（E） | **Nix**（C vs E） | [2.44.0](https://releases.1password.com/developers/cli/)（2026-12-17 公開）は Go のセキュリティ修正を含む。[nixpkgs の更新](https://github.com/NixOS/nixpkgs/commit/357363d2a42fea24ce46ae5191bce8e15087996b) と同じ macOS 用 pkg の SHA-256、署名・公証、op の Team ID を確認（2026-12-24）。固定版が追いついたら上書きを削除する。2.42.0（2026-11-03 公開）で npm / pnpm の Shell Plugin が追加され、Takumi Guard のトークンに使う。2.42.0 の Security 項目は Linux コンテナイメージのみ。`/usr/local/bin/op` に置かれる（アプリ連携の要件、宣言による配置）。check.sh が Developer ID（Team `2BUA8C4S2C` = AgileBits）を確認（2026-11-12） |
| sbx（`docker-sbx`） | 0.57.0 | C（Docker 公式の macOS tarball を SHA-256 で固定、unfree） | 登録なし | **Nix** | nixpkgs が 0.57.0 に達するまで `home/default.nix` で配布物を固定する。ビルド中の版確認を省き、check.sh が Sbx.app の Docker 署名（Team `9BNSXJN65R`）を確認 |
| codex | 0.180.0 | 固定 nixpkgs は 0.177.4（B） | aqua: SHA-256（C） | **Nix**（公式 macOS arm64 パッケージの一時固定） | 2026-12-24、ユーザー指定でこの版のみ公開後2日の待機を免除。公式 tar.gz の SHA-256 を固定し、CLI、補助実行ファイル、同梱 dylib の Apple Developer ID 署名を OpenAI の Team ID `2DC432GLL2` で検証。nixpkgs が 0.180.0 以上になると通常のソースビルドに戻る |
| agy（`antigravity-cli`） | 1.5.6 | C（Google 公式 tarball を固定 hash で取得、unfree。cache.nixos.org に無くローカルでビルド） | aqua: `[none]`（E） | **Nix**（C vs E） | T3 Code の Antigravity プロバイダが `agy acp`（1.5.0 以降に内蔵）を PATH から使う。バイナリは Developer ID（Team `EQHXZ8M8AV` = Google LLC）署名・公証済みを確認（`codesign` / `spctl`、2026-11-19）。自動更新は `AGY_CLI_DISABLE_AUTO_UPDATE=true`（公式の opt-out）で止め、zsh と launchd（GUI アプリ）の両方に設定。`agy update` は使わない。上流の新しい版 1.5.7 の公開から 7 日（2026-11-19）。下記「入れないもの」も参照 |

## mise で入れるもの（`mise/mise.toml`）

| ツール | 理由 | mise の Security |
|---|---|---|
| `node` | nixpkgs の `nodejs_26` が 26.14.0 のままで 2026-12-09 セキュリティリリース（CVE-2026-143941 / 143942 / 143943 / 143948 の High 4 件を含む計 17 件）が未修正のため移行（2026-12-10、AGENTS.md 判定 3）。24 系はグローバルに置かずプロジェクト単位で mise | checksum (sha256), gpg（A：`mise lock` 時に `SHASUMS256.txt.sig` を内蔵 OpenPGP 検証、導入時は `mise.lock` の sha256 を検証） |
| `aqua:k1LoW/mo` | nixpkgs の `mo` は別物（mustache の bash 実装、darwin 非対応） | checksum（C） |
| `github:microsoft/waza` | nixpkgs に無い | checksum（C） |
| `aqua:microsoft/tgrep` | nixpkgs に無い | checksum（C） |
| `github:init-co-jp/diff-tour` | nixpkgs に無い | checksum（C） |
| `npm:t3` | T3 Code の CLI。nixpkgs の `t3code`（0.1.6）は上流 0.1.8 から 1,169 commit 遅れていたため不採用（2026-11-12） | npm SLSA provenance（Takumi Guard 経由） |
| `npm:agent-desktop` | nixpkgs に無い。macOS 対応（npm の os に darwin）。postinstall で同梱バイナリを link するため `allow_builds` で本パッケージのみ許可 | npm SLSA provenance（Takumi Guard 経由） |
| `pnpm` | nixpkgs は 12.9.0 のまま 39 日未追従（2026-11-12 移行） | github_attestations（A） |
| `npm:textlint` | nixpkgs は 15.7.1 のまま 102 日未追従（2026-11-12 移行） | npm SLSA provenance（aube が導入時に検証） |
| `github:h4ckf0r0day/obscura` | nixpkgs は 0.2.2 のまま 53 日未追従。上流に checksums / attestation は無い（E）が、ユーザー承認（2026-11-12）。mise.lock の sha256 は GitHub のアセット digest と一致を確認（macos-arm64 / linux-x64） | lock のハッシュ固定のみ（E） |
| `npm:secretlint` | nixpkgs に無い | npm（Takumi Guard 経由） |
| `github:yusukebe/ax` | nixpkgs に無い。`ubi:` は検証なし（E）、`github:` は公開 `checksums.txt` で検証（C）。ユーザー承認（2026-11-11） | checksum（C） |
| `packslip:github.com/kotarotaniguchi0523/sbxray` | nixpkgs に無い。macOS / Windows のみ（linux-x64 アセット無し）。v0.3.1 は公開 2 日未満だが、自リポジトリでありユーザー承認（2026-12-25） | packslip: Sigstore OIDC（`release.yml` + repository ID）+ sha256（A） |

## 入れないもの（報告）

| ツール | 理由 |
|---|---|
| herdr | 使わない（ユーザー判断、2026-11-11）。参考: nixpkgs に無く、mise も `[none]`（E） |
| doppler / dotenvx / opencode | 使わない（ユーザー判断、2026-11-12）。doppler / dotenvx は秘密情報を 1Password で扱うため（codex は 2026-11-19 に Nix で導入へ変更） |
| antigravity-acp（nixpkgs 1.4.1） | 旧来の別配布の ACP サーバー（`dl.google.com` の zip。nixpkgs の `sourceProvenance` は未設定だが中身はバイナリ）。agy 1.5.0 以降は `agy acp` を内蔵し、T3 Code も 1.4.5 以前から agy へ移行させるため不要 |
| T3 Code の Antigravity「managed runtime」 | T3 が agy を自分で取得・自己更新する（宣言の外）。T3 の設定で Install / Update Antigravity を押さず、Binary path は空のまま（PATH の Nix 版 `agy` が使われる） |
| ghtkn | Windows の git credential helper。macOS は gh の期限付きトークン（`gh auth setup-git`）を使う |
| openclaw | 使わない（ユーザー判断、2026-11-11）。参考: nixpkgs が insecure 指定（プロンプトインジェクション、既定でシステム全体にアクセス） |
| ctx7 | 使わない（ユーザー判断、2026-11-12） |
| skillspector | Skills レーンで別途判定（PLAN.md） |

## Skills（`skills/apm.yml`、2026-11-12。2026-11-20 更新）

APM（Nix の `apm-cli`）で `claude`（`~/.claude/skills/`）・`codex`（`~/.agents/skills/`）・`antigravity`（`~/.gemini/config/skills/`）へ配置する（`home/default.nix` の `~/.gemini/config/skills.json` でも Antigravity のグローバル探索先に `~/.gemini/config/skills` を登録。opencode は当面配置しない）。
依存はすべて commit SHA で固定し、`skills/apm.lock.yaml` が配置ファイルの sha256 まで記録する。

- 適用: `tools/skills-apply.sh`（`tools/update.sh` から実行）。`apm install --global --frozen` → 配置漏れの確認 → `apm audit --ci`。
- 更新: Renovate（apm manager）が `apm.yml` の SHA を更新 → `skills-relock.yml` が lock を再生成 → ci の `skills` ジョブが
  cold な frozen install と `apm audit`（SARIF）を確認。
- **`apm update` は使わない**: SHA 固定の依存の更新先として annotated tag だけを候補にし、現在の版との新旧を比べない
  （`apm_cli/deps/revision_pins.py` `find_latest_annotated_tag`）。agent-browser（v0.41.2 → v0.22.3）、waza（v0.40.1 → v0.39.1）の
  ように古い版へ戻す案が出る。0.35.0 / 0.35.1（Nix でソースからビルド）の両方で確認した。`apm outdated` も同じ判定で誤る。
- yomiyasu の「hidden characters」警告は `scripts/*.py` の BOM（U+FEFF）除去処理に書かれた文字そのもの。`apm audit` は critical なし。
- agent-desktop の Skill（`agent-desktop` / `agent-desktop-macos`）は CLI（mise `npm:agent-desktop`）と同じ v1.2.0 に揃える。

| Skill | 固定 | 上流の状況（2026-11-12） |
|---|---|---|
| agent-browser | v0.41.2 | v0.42.0（11-10）・v0.43.0（11-12）。Renovate で更新 |
| agent-desktop / agent-desktop-macos | v1.2.0 | v1.3.0（11-12、2 日未満） |
| ax | v0.1.25 | 最新 |
| artifactshare | cli-v0.23.0（98e5977、2026-11-09 公開） | 公開 11 日経過（2026-11-20）。`artifactshare/artifactshare` の `packages/cli/skills/artifactshare` |
| yomiyasu | v2.5.0 | v3.0.0〜v3.1.0（major、11-10〜11-12）。Renovate で手動確認 |
| nu_scripts（nushell） | main @ 1e6533e | main @ 7541123（11-12、2 日未満） |
| explainer | main @ ccdd7ba | 変化なし |
| waza / waza-interactive | v0.40.1 | 最新 |
| modern-web-guidance | v1.0.5（f86bda7、2026-12-14 公開） | 公開 4 日経過（2026-12-18）。`GoogleChrome/modern-web-guidance` の `skills/modern-web-guidance`。Apache-2.0。SKILL.md は `npx modern-web-guidance@latest` を案内するが、ガイド 217 本が `guides/` に同梱されるので npx は使わずファイルを読む |

## Claude Code プラグイン（`claude-plugins/`、2026-11-13）

Skill 以外（サブエージェント定義など）を含むプラグインは、Claude Code のプラグイン機能で入れる。
`claude-plugins/.claude-plugin/marketplace.json` を**このリポジトリだけのマーケットプレイス**とし、各プラグインは
`git-subdir` + 40 桁の commit `sha` で固定する（Claude Code はその commit を取得する）。

- 適用: `tools/plugins-apply.sh`（`tools/update.sh` から実行）。`claude plugin marketplace add <repo>/claude-plugins`
  （リポジトリを移動した後は同じ名前のまま新しい場所に付け替わる）→ `install` → `update`（宣言の commit へ移る）。
- 点検: `tools/check.sh` が `~/.claude/plugins/installed_plugins.json` の `gitCommitSha` と宣言の `sha` を比べ、
  有効化（`enabledPlugins`）とマーケットプレイスの場所も確認する。別のマーケットプレイスから入れたプラグインは野良として出す。
- sandbox（sbx）向けの書き出し: `plugins-apply.sh` が各プラグインの導入済みの中身を `~/.local/share/mac-host-setup/claude-plugins/<name>/`
  に丸ごと置き換えてコピーする（Claude Code のキャッシュは版ごとのフォルダで、更新の直後は旧版も残るため、固定の場所に 1 版だけ置く）。
  sbx-setup の環境ファイルがこのフォルダを読み取り専用でマウントし、`CLAUDE_CODE_PLUGIN_DIRS` で読ませる
  （sandbox の中では何も導入しない。版はホストの宣言に従う）。`check.sh` は書き出しが導入済みの中身と一致するか、宣言に無いものが無いかを見る。
- **`/plugin marketplace add cursor/plugins` / `/plugin install` を手で実行しない**（上流の `main` に追従し、版が宣言の外で決まる）。
  自動更新もオンにしない。版の更新は `marketplace.json` の `sha` を変える PR で行う（公開から 2 日以上経った commit）。
- APM では入れられない: APM 0.35.0 は Agent Plugins 形式（`.claude-plugin/plugin.json`）のパッケージを `copilot` 以外の
  ターゲットに入れず、Skill を 1 つずつ入れる案しか出さない（agents が入らず、`/pstack:` の名前の対応も崩れる）。

| プラグイン | 固定 | 内容 | 上流の状況（2026-11-13） |
|---|---|---|---|
| pstack | `cursor/plugins` `harness/pstack/claude-code` @ c742dd6（v0.15.36、2026-10-27、GitHub の署名検証 verified） | Skill 58 個・agents 2 個（`poteto-agent` / `comment-sicko`）。hooks・MCP サーバーは無し。MIT | このパスの最新 commit。上流はタグ無し（`plugin.json` の `version` のみ）。作者は Lauren Tan（poteto）、Cursor 公式リポジトリの生成物で、README が Claude Code 向けの導入手順（`/plugin install pstack@cursor-plugins`）を案内している |

## 既知の脆弱性（vulnix、2026-11-11）

`vulnix` でシステムの閉包（system closure）を調べた結果、50 件の derivation が該当した。**採用したツール本体に、mise 側の版で修正済みの実在する CVE は無かった**ため、判定 3（CVE があれば mise）による変更は無い。

| 該当 | 内容 | 扱い |
|---|---|---|
| cargo 1.99.0（7 件） | MediaWiki の Cargo 拡張の CVE（名前の衝突） | 誤検知 |
| git 2.56.0（6 件） | Jenkins Git Plugin の CVE（名前の衝突） | 誤検知 |
| codex 0.167.0 | 別製品「Codex」（ノートアプリ）の XSS | 誤検知 |
| go 1.27.3 | ecies（Go のライブラリ）の CVE | 誤検知 |
| jq 1.8.2 | CVE-2026-44777 は「1.8.2rc1 以前」 | 1.8.2 正式版は対象外（mise 側も同じ版） |
| Haskell ライブラリ（network / warp / vault / safe / yaml 等） | 同名の別製品の CVE | 誤検知（ビルド時依存） |
| ShellCheck 0.11.0 | CVE-2021-28794（VS Code 拡張） | 誤検知 |

生データは `.agent/vulnix.json`（ローカルのみ）。CI 再構築時に定期実行し、誤検知は vulnix の whitelist に根拠付きで登録する（PLAN.md）。

## 既知の野良（宣言の外にある導入物）

このセッション以前から入っていたもの。`tools/check.sh` が毎回報告する。PATH は `home/default.nix` で維持している。

なし（2026-11-12。Docker Desktop は例外へ移した）。

## 例外（自己更新を認めるもの）

AGENTS.md の「ホスト側で版を決めない」の例外。**公式が推奨する導入方法が自己更新を前提**としているため、ユーザー判断で認める。
一覧の実体は `exceptions.tsv`（名前・Team ID・置き場所）。`tools/check.sh` が毎回、**置き場所**と **Apple 発行の Developer ID 証明書 + Team ID**（`codesign -R` の要件 1 つ）を検証し、外れたら通知する（野良としては報告しない）。

| もの | 場所 | 検証（check.sh が毎回確認） | 判断 |
|---|---|---|---|
| T3 Code（デスクトップ） | `/Applications/T3 Code (Beta).app`（公式 DMG、自己更新） | アプリ本体の `codesign --verify --deep --strict -R`（Apple 発行の Developer ID、Team `ARK85ZXQ4Z` = T3 Tools, Inc.）、公証済み | 例外として承認（2026-11-12）。nixpkgs 版は 0.1.6 で 1,169 commit 遅れ、機能差が大きい。CLI は mise `npm:t3` |
| Kanary（CLI） | `~/.local/bin/kanary` → `/Applications/Kanary.app/Contents/Helpers/kanary`（公式アプリ同梱、アプリと一緒に自己更新） | 置き場所、`codesign --verify --strict -R`（Apple 発行の Developer ID、Team `KBU2LK9533` = Kentaro Ejima）、公証済み | 例外として承認（2026-11-12）。リンクが AppTranslocation（一時領域）を指していたため `/Applications` 側へ張り直し |
| Docker Desktop | `/Applications/Docker.app`（公式 DMG、自己更新。CLI は `~/.docker/bin`） | アプリ本体の `codesign --verify --deep --strict -R`（Apple 発行の Developer ID、Team `9BNSXJN65R` = Docker Inc） | 例外として承認（2026-11-12）。sbx-setup がテンプレートを `docker buildx` でビルドするために必要 |
| Claude Code | `~/.local/bin/claude` → `~/.local/share/claude/versions/*`（公式ネイティブインストーラー、自己更新） | 実体が `~/.local/share/claude/versions/*` にあること、`codesign --verify --strict -R`（Apple 発行の Developer ID、Team `Q6L2SF6YDW` = Anthropic PBC） | 例外として承認（2026-11-11）。代替案: nixpkgs `claude-code`（固定できるが更新が遅れる）、`DISABLE_AUTOUPDATER` で版をリポジトリ管理（手間） |

## Nix の版の遅れ（2026-11-12 時点、flake.lock = nixpkgs-unstable @ 2026-11-06）

「最新」は上流の最新リリース（`mise latest`。公開 2 日未満を含む）。flake.lock は週次の flake-lock workflow で 2 日以上前の commit へ進む。

| ツール | Nix | 最新 | 遅れ |
|---|---|---|---|
| gh / gopls / jq / jujutsu | 2.103.3 / 0.24.0 / 1.8.2 / 0.47.1 | 同じ | なし |
| node | 26.13.0 | 26.13.1 | patch 1 |
| python | 3.15.0 | 3.15.2 | patch 2（vulnix で該当 CVE なし） |
| go | 1.27.3 | 1.27.4 | patch 1 |
| rust | 1.99.0 | 1.99.1 | patch 1 |
| uv | 0.13.5 | 0.13.7 | patch 2 |
| pi | 1.5.0 | 1.5.2 | patch 2 |
| rust-analyzer | 2026-11-02 | 2026-11-09 | 1 週 |
| nushell / betterleaks / textlint / rtk / agent-browser | 0.116.1 / 1.9.0 / 15.7.1 / 1.1.0 / 0.41.1 | 0.117.0 / 1.10.0 / 15.8.0 / 1.2.0 / 0.42.0 | minor 1 |
| mise | 2026.10.17 | 2026.11.6 | 約 3 週 |
| pnpm | 12.9.0 | 12.18.0 | minor 9 |
| T3 Code（参考・廃止） | 0.1.6 | 0.1.9 | 1,169 commit 以上 → 公式 DMG（例外）へ |

大半は patch〜minor 1 の遅れで、AGENTS.md の判定（同レベル・A vs B は Nix）を変える理由はない。pnpm / mise は遅れが大きいが、
既知の CVE（判定 3）には当たらないため Nix のまま。機能差で困るものが出たら、T3 Code と同様に個別に再判定する。

## npm ツールの導入時検証（2026-11-12）

mise 2026.10.17 では npm: ツールを pnpm で導入しており、**導入時に npm の provenance は検証されていなかった**。
mise 2026.11.5 は paranoid 下で pnpm を拒否する（provenance を検証できないため）。`[settings.npm] package_manager` を
組み込みの **aube** に変更し、Takumi Guard（`npm.flatt.tech`）経由で provenance を検証して導入できることを確認した
（npm:t3 / agent-desktop / secretlint / textlint）。

## PR 学習用の Three.js と動画出力（2026-12-25）

- `tools/compare-source.sh threejs npm:three` では固定 nixpkgs の `threejs` は無し、mise の npm バックエンドは `Security: [none]`。CLI を含まないライブラリなので、自前の [Nix derivation](pkgs/pr-review-lab.nix) で [three 0.188.0](https://registry.npmjs.org/three/0.188.0)（npm の公開時刻 2026-12-21 05:03 UTC）を固定した。公式 npm 配布物の SHA-512 とホストの npm レジストリの integrity が一致。Nix で tarball の SHA-256 を検証し、ES modules 2 本と MIT ライセンスを取り出す。npm のスクリプトは実行しない。配布元の署名や provenance は未検証でレベル C。Home Manager が `~/.local/share/three/` に公開する。
- `tools/compare-source.sh ffmpeg` は Nix 9.0.2、ソースハッシュあり、aarch64-darwin 対応、cache.nixos.org の署名あり（B）。mise は conda で `Security: [none]`。Nix の ffmpeg を生成コマンドの PATH にだけ追加し、libx264 の出力を確認した。
- Node は既存の mise、gh は Nix、Claude Code は既存の署名点検対象。モデルは `claude-opus-5-6`。Chrome はホストに既にある Google Chrome を一時プロファイルで使用し、今回の宣言はブラウザを導入・更新しない。外部モデル素材、追加の Claude Code プラグイン、CDN は使わない。
