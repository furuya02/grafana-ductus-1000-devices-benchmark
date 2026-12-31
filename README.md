# grafana-ductus-1000-devices-benchmark

English | [日本語](README.ja.md)

A sample that writes 7 days of data recorded every minute by 1000 devices (about 10.08 million items) into DynamoDB, and measures the response time, the number of items read, and the consumed RCU when showing it in Grafana through the OSS [Ductus (dynamodb-timeseries-api)](https://github.com/furuya02/dynamodb-timeseries-api). The Ductus code is not modified; this repository only provides a configuration file (ductus/datasets.yaml), a benchmark script, and a dashboard.

Note: writing the data (pnpm seed) costs about $7 for DynamoDB on-demand writes (ap-northeast-1, about 10.08 million items × $0.715 per million). Delete the table with the cleanup steps when you are done.

| Dataset | Limits | Purpose |
|---|---|---|
| devices | Defaults (maxItems 50000 / maxRcu 1000 / maxKeys 20, etc.) | See how far the default limits can read |
| devices_wide | maxItems, maxPages, maxRcu and maxKeys raised | See where it stops when the limits are removed |

## Structure

```
.
├── cdk/                          CDK that creates the device table
├── scripts/
│   ├── seed.ts                   Writes dummy data (1000 devices × every minute × 7 days)
│   └── bench.ts                  Calls the API for combinations of devices × range × aggregation and prints a table
├── ductus/datasets.yaml          Ductus configuration
└── grafana/
    ├── dashboards/               Dashboard (lines of 20 devices and the API information)
    ├── alerting/                 Empty (so that the Ductus sample alerts are not loaded)
    └── docker-compose.override.yml Override for the Ductus docker-compose.yml
```

## Requirements

- Node.js 22 or later, pnpm 10 or later
- Docker (local Grafana)
- AWS CLI v2, and an AWS account where CDK bootstrap is done

## Setup

Place the two repositories side by side in the same directory (the relative paths in docker-compose.override.yml assume this layout).

### 1. Create the table and write the data

```bash
git clone https://github.com/furuya02/grafana-ductus-1000-devices-benchmark.git
cd grafana-ductus-1000-devices-benchmark
pnpm install
export AWS_REGION=ap-northeast-1
pnpm cdk-deploy
pnpm seed
```

seed first prints the period to write and the value of `--end`. Keep this value because the benchmark uses it. If seed stops halfway, resume with the last printed `--start` value and the same `--end`.

```bash
pnpm seed --end <printed value> --start <last printed value>
```

Writing takes about 15 minutes (the on-demand table scales gradually with the writes).

### 2. Deploy Ductus

```bash
cd ..
git clone --branch v0.1.0 https://github.com/furuya02/dynamodb-timeseries-api.git
cd dynamodb-timeseries-api
pnpm install
pnpm cdk-deploy -c config=$(pwd)/../grafana-ductus-1000-devices-benchmark/ductus/datasets.yaml -c auth=apiKey
```

The Ductus stack name is DynamodbTimeseriesApiStack. Make sure no other Ductus is deployed in the same account and region before you run this (it would be overwritten).

### 3. Start Grafana

```bash
export TSAPI_API_KEY=$(aws apigateway get-api-key --api-key <API key ID> --include-value --query value --output text)
pnpm grafana-config
docker compose -f grafana/docker-compose.yml -f ../grafana-ductus-1000-devices-benchmark/grafana/docker-compose.override.yml up -d
```

## Verification

### 1. Benchmark

In the directory of this repository, set the endpoint and the API key in environment variables and run:

```bash
export TSAPI_ENDPOINT=<Endpoint in the deployment outputs>
export TSAPI_API_KEY=$(aws apigateway get-api-key --api-key <API key ID> --include-value --query value --output text)

# Default limits (1, 5, 20 devices × 1 hour to 7 days × raw, 5-minute average, 1-hour average)
pnpm bench --end <--end of seed>

# Dataset with raised limits (100, 500, 1000 devices)
pnpm bench --dataset devices_wide --end <--end of seed> --keys 100,500,1000 --ranges 1h,24h --modes latest,1h --sleep 31
```

For each combination, the status, the response time (median of 3 runs), the number of items read, the consumed RCU, the limit that truncated the read, the number of returned points, and the response size are printed as tab-separated values.

### 2. Dashboard

1. Open http://localhost:3000/ and select "Dashboards" → "dynamodb-timeseries-api" → "1000 devices benchmark (Ductus)"
2. Check that the 20 devices × 24 hours panel shows 20 lines and the API information on the right shows no truncation
3. Check that the API information of the 20 devices × 7 days (default limits) panel shows maxItems and the panel has fewer than 20 lines
4. Check that the 20 devices × 7 days (raised limits) panel shows no truncation and 20 lines

## Cleanup

```bash
# In the Ductus directory (docker compose fails when TSAPI_API_KEY is not set, so pass a dummy value)
TSAPI_API_KEY=x docker compose -f grafana/docker-compose.yml -f ../grafana-ductus-1000-devices-benchmark/grafana/docker-compose.override.yml down
pnpm cdk-destroy -c config=$(pwd)/../grafana-ductus-1000-devices-benchmark/ductus/datasets.yaml -c auth=apiKey
# In the directory of this repository (the table and about 10.08 million items are deleted)
cd ../grafana-ductus-1000-devices-benchmark
pnpm cdk-destroy
```

## Cost

| Item | Estimate (ap-northeast-1) |
|---|---|
| DynamoDB writes (about 10.08 million items) | About $7.2 |
| DynamoDB reads (tens of thousands of RCU for the whole benchmark) | Less than $0.01 |
| DynamoDB storage (less than about 1 GB; charged monthly while it remains) | Until deleted |
| API Gateway, Lambda, CloudWatch Logs | Negligible |

## License

MIT
