// ---------------------------------------------------------------
// 1000 台のデバイスが 1 分ごとに記録するテーブル（Ductus の応答時間と RCU を実測する題材）
// オンデマンド課金。cdk destroy でテーブルごと削除する
// ---------------------------------------------------------------
import * as cdk from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import type { Construct } from 'constructs';

export class DevicesStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);
    // deviceId = device-0001 〜 device-1000、ts = epoch ミリ秒
    // 属性: temperature（℃）、humidity（%）
    new dynamodb.Table(this, 'Devices', {
      tableName: 'grafana-ductus-1000-devices-benchmark-devices',
      partitionKey: { name: 'deviceId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'ts', type: dynamodb.AttributeType.NUMBER },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
  }
}
