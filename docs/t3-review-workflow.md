# T3 Code で PR 教材を生成する

このリポジトリに新しく届く PR を学習対象にするには、T3 Code の **Workflows** だけで始められる。既存 PR への追加 push も追いたいときだけ GitHub Webhook を追加する。どちらも生成処理には PR 番号だけを渡す。

## 適用と最初の確認

1. マージ後、通常の手順で Terminal.app から `tools/update.sh` を実行する。Home Manager が [定義](../review-lab/workflow.ts) にこのホストのプロジェクトと実行ファイルのパスを入れ、`~/.t3/workflows/pr-review-lab.ts` に配置する。ファイル内の置換記号が残っているソースをそのままコピーしない。T3 のホームや `T3CODE_WORKFLOWS` を変更している場合は実際の監視先と配置先をそろえる。
2. T3 の対象プロジェクトで GitHub の PR を読めることを確認する。Settings → Labs → Workflows を有効にすると、定義の読み込み後に開かれた PR が約 1 分ごとの監視対象になる。**生成時は差分抜粋がモデルに送信され、利用枠を消費する**。常時監視が不要なら Workflows を有効にせず CLI から直接生成できる。
3. 既存 PR には手動起動を使う。例の 123 とキーを実際の対象に合わせる。キーを再利用すると T3 は元の実行を返す。別の改訂を取り込む場合は新しいキーにする。

```bash
t3 workflow start pr-review-lab --input '{"number":123}' --key pr-123-v1
t3 workflow list --limit 10
```

[T3 公式の Workflows](https://t3.codes/docs/workflows) と [CLI リファレンス](https://t3.codes/docs/cli) に設定と操作がある。デスクトップ Beta 0.1.17 の同梱実装および手元の `t3 workflow start --help` でも確認した。Labs の機能なので、版を更新するときは読み込み方法やトリガーの仕様を再確認する。

## 3 つの定義の役割

| 定義 | 入力と判断 |
| --- | --- |
| `pr-review-lab-opened` | `pullRequests.opened` が通知した GitHub ホスト、リポジトリ、PR 番号を確認する。既存 PR は初回に一括生成されない。 |
| `pr-review-lab-hook` | `webhook('github')` の本文を署名検証し、同じ公開リポジトリ内の PR で `opened`、`reopened`、`synchronize`、`ready_for_review` のときに進む。 |
| `pr-review-lab` | 上の両経路から呼ばれる共通処理。手動でも起動できる。正の整数だけを固定コマンドの引数に渡す。同時実行は 1 件、制限時間は 30 分。 |

T3 は名前の付いた処理単位（step）の完了結果を保存する。再開時には本体の先頭から実行して、完了済みの結果を再利用する。このため Keychain の参照とコマンド実行をそれぞれ step に閉じ込めた。モデル呼び出しの途中で終了すると、再開時に課金が重なる可能性がある。生成失敗時は自動再試行を止めている。既存の実行がある状態で本体を変更するときは、[公式の定義ガイド](https://github.com/pingdotgg/t3code/blob/main/skills/t3-workflows/SKILL.md) に沿って旧版を残し `version` を上げる。

## 追加 push を追うとき

- GitHub から安全に到達できる HTTPS の受け口が必要。用意できない場合は新規 PR の監視と手動起動を使う。T3 の管理画面やサーバー全体はインターネットに公開しない。
- macOS のキーチェーンアクセスで、サービス名 `pr-review-lab.github-webhook` の汎用パスワードとして十分に長いランダムな共有鍵を 1 件登録する。GitHub の Secret に同じ値を使う。鍵をコマンド行や Nix 設定に書かない。
- `t3 workflow hooks` の出力から `pr-review-lab-hook` の `github` 用パスだけを使用する。**パス自体が秘密**なのでログや会話に貼らない。HTTPS の入口はこのパスへの POST だけを許可し、本文を変換せず、署名・イベント・配信 ID のヘッダーを保持する。アクセスログにパスを残さない。
- GitHub の対象リポジトリの Settings → Webhooks で、この URL、`application/json`、上記 Secret、SSL 検証有効、イベントは **Pull requests** のみを選ぶ。GitHub の ping は生成対象外。実際の PR 配信後に GitHub の Recent Deliveries と T3 の実行履歴の両方で確認する。
- T3 は同じ `X-GitHub-Delivery` の再送を重複として扱い、1 MiB 超の本文を拒否する。ポーリングと webhook の両方で同じ PR が届く場合や、異なる配信 ID で同じ変更が届く場合もある。生成対象はコマンド実行時に GitHub API から読み直した版で、すべての中間コミットの保存は保証しない。

署名は生の UTF-8 本文に対する HMAC-SHA256 を固定長で比較する。URL が有効なら署名検証より先に T3 に入力が届き、実行履歴に残り得る。履歴へのアクセス権も絞る。署名が正しくても PR の内容は信頼せず、[GitHub 取得処理](../review-lab/github.mjs) がリポジトリと作成者を再確認する。詳細は GitHub の[配信の検証](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries)と[運用上の推奨事項](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks)を参照。

## 履歴の読み方と再開

`t3 workflow show <id>` で失敗した処理を確認する。`verify` なら Keychain の登録とアクセス権、`generate` なら対象 PR の適格性、認証、既存の生成物を確認する。必要に応じて子の実行 ID に対し `t3 workflow resume <id>` を実行する。対象外なら `t3 workflow cancel <id>` で終了する。署名不一致などで除外した実行は `t3 workflow list --status skipped` で調べる。

[Scheduled Tasks の On webhook](https://github.com/pingdotgg/t3code/blob/main/docs/user/project-settings.md) は、受信時にプロンプトを送る別機能。署名設定、条件フィルター、一定時間内の配信を 1 件にまとめる機能がある。今回の Workflow では登録を追加する必要はない。Scheduled Tasks の設定が Workflow にも適用されるとは仮定しない。

`node --test review-lab/workflow.test.mjs` で署名改変、対象外のイベントとリポジトリ、不正な引数、正常な 3 経路を検査できる。テストでは T3 と外部コマンドを代替している。実際の Webhook 到達性や Keychain の許可は適用後に確認する。
