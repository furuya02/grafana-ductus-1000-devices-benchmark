# grafana-ductus-1000-devices-benchmark

[English](README.md) | 日本語

1000 台のデバイスが 1 分ごとに記録した 7 日分のデータ（約 1,008 万件）を DynamoDB に入れ、OSS の [Ductus（dynamodb-timeseries-api）](https://github.com/furuya02/dynamodb-timeseries-api) 経由で Grafana に表示するときの、応答時間・読んだ件数・消費 RCU を計測するサンプルです。Ductus のコードは変えず、設定ファイル（ductus/datasets.yaml）、計測スクリプト、ダッシュボードだけを用意しています。

注意: データの投入（pnpm seed）は、DynamoDB のオンデマンドの書き込みで約 $7 かかります（ap-northeast-1、約 1,008 万件 × $0.715 / 100 万件）。確認が終わったら、必ず片付けの手順でテーブルを削除してください。

| データセット | 上限 | 用途 |
|---|---|---|
| devices | 既定のまま（maxItems 50000 / maxRcu 1000 / maxKeys 20 など） | 既定の上限で、どこまで読めるかを確かめる |
| devices_wide | maxItems・maxPages・maxRcu・maxKeys を引き上げ | 上限を外したときに、どこで止まるかを確かめる |

## 構成

```
.
├── cdk/                          デバイスのテーブルを作る CDK
├── scripts/
│   ├── seed.ts                   ダミーデータ（1000 台 × 1 分ごと × 7 日分）の投入
│   └── bench.ts                  台数 × 期間 × 集計の組み合わせで API を呼び、結果を表にする
├── ductus/datasets.yaml          Ductus の設定
└── grafana/
    ├── dashboards/               ダッシュボード（20 台の折れ線と、API の情報）
    ├── alerting/                 空（Ductus のサンプルのアラートを読み込まないため）
    └── docker-compose.override.yml Ductus の docker-compose.yml に重ねる設定
```

## 必要なもの

- Node.js 22 以上、pnpm 10 以上
- Docker（ローカルの Grafana）
- AWS CLI v2、CDK の bootstrap が済んだ AWS アカウント

## 構築手順

2 つのリポジトリを、同じディレクトリに並べて置きます（docker-compose.override.yml の相対パスがこの配置を前提にしています）。

### 1. テーブルの作成とデータの投入

```bash
git clone https://github.com/furuya02/grafana-ductus-1000-devices-benchmark.git
cd grafana-ductus-1000-devices-benchmark
pnpm install
export AWS_REGION=ap-northeast-1
pnpm cdk-deploy
pnpm seed
```

seed は、最初に書き込む期間と `--end` の値を表示します。この値は計測で使うので、控えておきます。途中で止まった場合は、最後に表示された `--start` の値と、同じ `--end` を指定して再開します。

```bash
pnpm seed --end <表示された値> --start <最後に表示された値>
```

投入にかかる時間は、15 分ほどです（オンデマンドのテーブルが、書き込みに合わせて徐々にスケールします）。

### 2. Ductus のデプロイ

```bash
cd ..
git clone --branch v0.1.0 https://github.com/furuya02/dynamodb-timeseries-api.git
cd dynamodb-timeseries-api
pnpm install
pnpm cdk-deploy -c config=$(pwd)/../grafana-ductus-1000-devices-benchmark/ductus/datasets.yaml -c auth=apiKey
```

Ductus のスタック名は DynamodbTimeseriesApiStack です。同じアカウント・リージョンに、ほかの用途の Ductus がデプロイされていないことを確かめてから実行してください（上書きになります）。

### 3. Grafana の起動

```bash
export TSAPI_API_KEY=$(aws apigateway get-api-key --api-key <API キー ID> --include-value --query value --output text)
pnpm grafana-config
docker compose -f grafana/docker-compose.yml -f ../grafana-ductus-1000-devices-benchmark/grafana/docker-compose.override.yml up -d
```

## 動作確認

### 1. 計測

このリポジトリのディレクトリで、エンドポイントと API キーを環境変数に入れて実行します。

```bash
export TSAPI_ENDPOINT=<デプロイの出力の Endpoint>
export TSAPI_API_KEY=$(aws apigateway get-api-key --api-key <API キー ID> --include-value --query value --output text)

# 既定の上限（1・5・20 台 × 1 時間〜7 日 × 生データ・5 分平均・1 時間平均）
pnpm bench --end <seed の --end>

# 上限を引き上げたデータセット（100・500・1000 台）
pnpm bench --dataset devices_wide --end <seed の --end> --keys 100,500,1000 --ranges 1h,24h --modes latest,1h --sleep 31
```

台数・期間・集計ごとに、ステータス、応答時間（3 回の中央値）、読んだ件数、消費 RCU、打ち切った上限、返した点の数、応答サイズが、タブ区切りで表示されます。

### 2. ダッシュボード

1. http://localhost:3000/ を開き、「Dashboards」→「dynamodb-timeseries-api」→「1000 devices benchmark (Ductus)」を選びます
2. 「20 台 × 24 時間」に 20 本の折れ線が表示され、右の「API の情報」で打ち切りが「なし」であることを確かめます
3. 「20 台 × 7 日（既定の上限）」の右の「API の情報」に maxItems と表示され、折れ線が 20 本より少ないことを確かめます
4. 「20 台 × 7 日（上限を引き上げ）」では、打ち切りが「なし」で、20 本が表示されることを確かめます

## 片付け

```bash
# Ductus のディレクトリで（TSAPI_API_KEY が未設定だと docker compose がエラーになるため、ダミーの値を渡す）
TSAPI_API_KEY=x docker compose -f grafana/docker-compose.yml -f ../grafana-ductus-1000-devices-benchmark/grafana/docker-compose.override.yml down
pnpm cdk-destroy -c config=$(pwd)/../grafana-ductus-1000-devices-benchmark/ductus/datasets.yaml -c auth=apiKey
# このリポジトリのディレクトリで（テーブルと約 1,008 万件のデータが削除されます）
cd ../grafana-ductus-1000-devices-benchmark
pnpm cdk-destroy
```

## 費用

| 項目 | 目安（ap-northeast-1） |
|---|---|
| DynamoDB の書き込み（約 1,008 万件） | 約 $7.2 |
| DynamoDB の読み込み（計測一式で数万 RCU） | $0.01 未満 |
| DynamoDB の保存（約 1GB 未満。置いたままにすると月額で課金） | 削除するまで発生 |
| API Gateway・Lambda・CloudWatch Logs | わずか |

## ライセンス

MIT
