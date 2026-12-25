# T3 Code で PR を Three.js 教材にする

## 起動と公開範囲

マージ後に通常の手順で Terminal.app から `tools/update.sh` を実行する。Home Manager が [定義](../review-lab/workflow.ts) を `~/.t3/workflows/pr-review-lab.ts` に置く。T3 Code でこの ghq プロジェクトを開き、Settings → Labs → Workflows が有効なら読み込み後に新規 PR の監視が始まる。ワークフロー専用ディレクトリを変更している場合は配置先も合わせる。既存の Chrome、WebGL 2、GitHub への書き込み権限、T3 の Claude 認証、モデル利用枠が必要。

| T3 の定義 | 入口 |
|---|---|
| `pr-review-lab-opened` | `T3.pullRequests.opened` が同じプロジェクトに新しく届いた PR を約 1 分ごとに検知 |
| `pr-review-lab-request` | `T3.webhook('review')` が本文 `{"number":129}` の POST を受理。GitHub 側の Webhook 設定は不要 |
| `pr-review-lab-hook` | `T3.webhook('github')` が GitHub から署名付きの PR イベントを受け取る任意の入口 |
| `pr-review-lab` | 上の入口が `T3.invoke` する共通処理。既存 PR には手動でも使える |

```bash
t3 workflow start pr-review-lab --input '{"number":129}' --key review-129-a
t3 workflow list --limit 10
```

同じキーは同じ実行を返す。別の改訂には新しいキーを使う。手動入力で `issue` に正の整数を指定すると、PR とその Issue だけに出す。指定がなければ GitHub が返すクローズ対象の先頭 50 件から同じリポジトリの Issue を選ぶ。無関係な Issue は新設しない。

## T3 Code の中で何が動くか

1. **prepare** で GitHub から PR を再取得する。同一の公開リポジトリで、所有者・メンバー・共同作業者・許可した更新 bot の PR が対象。先頭 100 ファイル、各 8,000 文字、差分合計 48,000 文字までを使う。前後で base と head が変わったら中断する。
2. **author** は `T3.agent`。実機のプロバイダー ID `claudeAgent` と `claude-opus-5-6` を指定し、承認が必要なモードで新規スレッドを作る。差分は信頼しないデータとして渡す。生成コード、タイトル、操作名、秒数を `t3_submit_output` で返す。差分と出力が T3 の履歴に残る。想定外のツール実行は承認しない。
3. **render** は Opus が書いた JavaScript を専用 Worker 内で実行する。Three.js と作品を HTML に同梱し、CSP で外部通信を制限する。共通部分は描画面、時刻、操作入力、録画。映像も操作時の分岐もモデルのコードが決める。Chrome の一時プロファイルと継承パイプで 1280 × 720、24 fps の無音動画を出す。Worker は OS レベルの隔離ではなく、資源の過剰消費や生成内容の誤りは起こり得る。
4. **publish** は改訂を再確認し、[PR Artifacts](https://docs.github.com/en/rest/pulls/artifacts) に head SHA 付きの HTML と MP4 を参照する Markdown を名前で作成・更新する。[Issue Artifacts](https://docs.github.com/en/rest/issues/artifacts) では PR 番号を名前に含め、同じ投稿者のものを更新する。動画は [GitHub 公式拡張の添付処理](https://github.com/github/gh-pr-artifact/blob/main/internal/attachments/client.go) に沿ってアップロードする。HTML はソースを確認してから Preview を開く。

同時実行は 1 件。成果物は `.agent/review-lab/v2/<番号>/<base>-<head>/` にキャッシュする。再開は `t3 workflow show <id>` で失敗箇所を確認して `t3 workflow resume <id>`。成功したステップは復元される。生成コード自体が壊れているときは新しいキーで起動し直す。PR が動いたときも新しい実行にする。

## T3 Webhook の扱い

`t3 workflow hooks` が返すパスは認証情報を含む。保存・貼り付け・アクセスログへの記録を避ける。T3 サーバーの URL に目的のパスを付けて POST する。再送には同じ `Idempotency-Key` を使う。共有相手は生成と公開を起動できる。外部から必要な場合も T3 の管理画面全体を公開しない。

追加 push も追う場合だけ、GitHub の Pull requests イベントを T3 の `github` 用 URL に JSON で配信する。署名用の共有鍵は GitHub の Secret と macOS Keychain の汎用パスワード（サービス名 `pr-review-lab.github-webhook`）に置く。生の本文の [HMAC-SHA256](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries) を検証し、opened、reopened、synchronize、ready_for_review に絞る。署名確認は T3 がリクエストを受け取った後なので履歴へのアクセスも制限する。

## 調査した実装

デスクトップ Beta 0.1.17 の同梱 API と [同版のソース](https://github.com/pingdotgg/t3code/tree/v0.1.17/apps/server/src/workflows) を照合した。CLI は 0.1.16。次の仕様は Labs の変更時に再確認する。

- [WorkflowRuntime.ts](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/server/src/workflows/WorkflowRuntime.ts#L168-L219) は API をグローバルに渡し、モジュール直下で登録した定義を収集する。[テスト](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/server/src/workflows/WorkflowRuntime.test.ts) は読み込み失敗と再読み込みも扱う。
- [WorkflowEngine.ts](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/server/src/workflows/WorkflowEngine.ts#L583-L642) は作成日時で新規 PR を判定する。[同ファイルの配信処理](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/server/src/workflows/WorkflowEngine.ts#L716-L779) は秘密のパスを検証し、配信 ID で重複を抑え、新規実行をフックごとに毎分 60 件に制限する。Scheduled Tasks は別機能。
- [WorkflowAgentThreads.ts](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/server/src/workflows/WorkflowAgentThreads.ts#L217-L252) がモデルを選び、[workflowAgent.ts](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/server/src/workflows/workflowAgent.ts) が出力を検査する。[公開 API](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/server/src/workflows/api.ts) と [forgeApi.ts](https://github.com/pingdotgg/t3code/blob/v0.1.17/apps/server/src/workflows/forgeApi.ts) に Artifact の書き込み操作はない。

`node --test review-lab/*.test.mjs` は T3 と外部処理を代替した回帰テスト。実際の受信と投稿の確認には [Workflows](https://t3.codes/docs/workflows) の実行履歴と GitHub の Artifacts を使う。
