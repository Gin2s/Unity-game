# ark

本リポジトリは、以下の 2 つの開発ライン（戦闘プロトタイプ＆デスクトップアプリ / Unity 探索ダンジョン基盤）と共有仕様書を収録しています。

- `prototype/` & `desktop/`: 自我ドロー × バグ敵タクティカル・プロトタイプ＆Electron デスクトップアプリ
- `Rogue/`: Unity 製 2D 探索型ダンジョンゲーム基盤
- `docs/ゲーム開発仕様書.md`: ゲーム開発共有仕様書テンプレート

---

## 1. ARK バトルプロトタイプ & デスクトップアプリ (`prototype/` / `desktop/`)

自我ドロー × バグ敵タクティカル・プロトタイプ＆デスクトップアプリ（Electron）。

### デスクトップアプリとして起動する

初回のみ依存パッケージ（ローカル Electron）を導入済みであれば、以下のいずれかで独立ウィンドウとして起動できます。

- エクスプローラーから `start-ark.bat` をダブルクリック
- またはターミナルで以下を実行：

```powershell
npm start
```

※ 初回環境構築時は `npm install`（または `npm install --save-dev electron`）を実行してください。ブラウザで直接遊ぶ場合は引き続き `prototype/index.html` を開くだけで動作します。

### コマンド一覧

- `npm start`: Electron デスクトップアプリを起動
- `npm test`: ゲームロジック・静的整合性テスト（`node --test prototype/tests/engine.test.mjs`）を実行
- `npm run balance`: バランス設定シート（`prototype/balance.js`）の実効確率計算＆整合性チェックを実行
- `npm run smoke`: Electron ヘッドレススモークテスト（起動・描画・エラー有無）を実行
- `npm run sprites` / `npm run backgrounds`: ドット絵スプライト・セクター背景を再生成

### バランス調整のやり方

確率・基礎バグ度・倍率・スケーリングなどのバランス数値は [prototype/balance.js](prototype/balance.js) の1ファイルに集約しています。数値を変更したあと `npm run balance` で実効確率(%)と設定ミスを確認でき、アプリ側はリロード（`Ctrl+R`）または再起動で即座に反映されます。

### 主なキーボードショートカット

- `Enter` / `Space`: コマンド実行・ドラフト確定・サルベージ次へ
- `1`〜`3` / `↑` `↓`: 味方機体選択（ドラフト・大技モーダル・整備中は `1`〜`6` / `1`〜`4` で項目選択）
- `A` / `B` / `C` / `←` `→`: 敵ターゲット照準変更
- `Q` / `E`: 2回ドロー時の技候補切替
- `4`〜`8`: アイテム使用（解除セル / 再ドロー / ブースター / 修復ゲル / 同期アンカー）
- `Y` / `X`: 同期確保した敵機体の即参戦 / 解体（戦闘中非ブロッキング操作）
- `O`: 非常オーバークロック / `P`: 改造パーツ / `T`: 演出速度切替 / `L`: ログ開閉 / `?`: ヘルプ / `Esc`: モーダル閉じ / `F11`: 全画面切替（アプリ版）

---

## 2. Rogue-like Dungeon Exploration (`Rogue/`)

このプロジェクトは、Unityで動く2D探索型ダンジョンゲームの基盤です。

プレイヤーはマウスクリックで隣接する部屋を選択し、電力リソースを管理しながら探索を進めます。

### できること

- 3層構造のダンジョン生成
- 各層はランダムに生成される部屋の集合で構成
- 階段部屋で「次の層へ進む / 留まる」選択が可能
- 3層目の最奥にボス部屋を配置
- 隣接部屋をマウスクリックで移動
- 部屋移動ごとに電力を1消費
- 2層以上へ進むと前の層は非表示になり、現在の層のみが表示される
- 各層のスタート部屋は `Basement` 扱いで、階層移動後に全回復
- フェード付きのイベント画面を表示

### 主要スクリプト

- `Rogue/Assets/Scripts/DungeonGenerator.cs`
  - マルチフロア迷宮生成、部屋配置、階層遷移、電力管理、イベント割り当て
- `Rogue/Assets/Scripts/DungeonRoom.cs`
  - 部屋状態、層情報、表示/非表示、クリック移動
- `Rogue/Assets/Scripts/RoomEventManager.cs`
  - イベント画面、選択UI、フェード制御
- `Rogue/Assets/Scripts/CameraFollow.cs`
  - カメラを現在部屋に追従

### Unityでのセットアップ手順

1. `Rogue` フォルダをUnityで開く
2. `Rogue/Assets/Scripts` のスクリプトがプロジェクトに存在することを確認
3. `Hierarchy` に空のオブジェクト `DungeonManager` を作成
   - `DungeonGenerator` をアタッチ
4. `Hierarchy` に空のオブジェクト `RoomParent` を作成
   - `DungeonGenerator.roomParent` に割り当て
5. ルーム用プレハブ `RoomPrefab` を作成
   - `Create Empty` で `RoomPrefab` を作成
   - `Add Component` で `Sprite Renderer` を追加し、スプライトを割り当てる
   - `Add Component` で `Box Collider 2D` を追加
   - `Add Component` で `DungeonRoom` を追加
   - `Project` ウィンドウにドラッグしてプレハブ化
6. `DungeonManager.roomPrefab` に `RoomPrefab` を割り当て
7. `DungeonGenerator` の設定を調整
   - `roomCount`：生成する部屋数
   - `gridSize`：マップの広さ
   - `floorCount`：階層数
   - `floorSpacing`：層間の表示距離
   - `eventSpawnChance`：イベント発生確率
8. シーンを保存し、`Play` で動作確認

### 電力とイベントの仕組み

- `Power` は初期値 `10`
- 部屋移動ごとに `Power` が `1` 減少
- `Power` が `0` になるとゲームオーバー
- `Basement` に移動すると `Power` が全回復
- 階段を使って次の層へ進むと、その層の最初の部屋が `Basement` 扱いになる
- 部屋にランダムイベントが割り当てられた場合、イベント画面が表示される
- 「電力回復イベント」は1度きりで、再度同じ部屋で発生しない

### UIについて

- `DungeonGenerator.powerText` を割り当てると指定した `Text` に電力と階層を表示
- `powerText` が未割当の場合は自動で `Canvas` と `Text` が生成される
- `RoomEventManager` はイベント画面と2ボタン選択UIを自動生成する

### 進行中の仕様

- 3層目の最奥部屋は `Boss` ルームに設定
- 2層以降では前の層は非表示になり、現在の層のみ表示される
- `roomPrefab` テンプレートは生成時に非表示にしてHierarchyに残さない

### 今後追加したい機能

- 複数種類の部屋イベント
- 戦闘イベント
- アイテムや装備
- マップおよびステージの進行管理
- 本格的なボス戦とクリア条件
