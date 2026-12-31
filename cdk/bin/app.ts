#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { DevicesStack } from '../lib/devices-stack';

const app = new cdk.App();
new DevicesStack(app, 'GrafanaDuctus1000DevicesBenchmarkStack', {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION ?? 'ap-northeast-1' },
});
