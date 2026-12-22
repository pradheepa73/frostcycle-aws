#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { FrostCycleStack } from '../lib/frostcycle-stack';

const app = new cdk.App();
new FrostCycleStack(app, 'FrostCycle', {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION ?? 'ap-south-1' },
  description: 'FrostCycle v14 - verifiable pseudonymous gift draw (backend + static hosting)',
});
