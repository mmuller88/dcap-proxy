#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { DcapProxyStack } from '../lib/dcap-proxy-stack';

const app = new cdk.App();

new DcapProxyStack(app, 'DcapProxyStack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION || 'us-east-1',
  },
  description: 'DCAP-enabled MCP proxy with Lambda Function URL and static dashboard',
});

app.synth();

