import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as path from 'path';

export class DcapProxyStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // Lambda function for MCP proxy with DCAP tracking
    const proxyFunction = new NodejsFunction(this, 'ProxyFunction', {
      entry: path.join(__dirname, '../lambda/proxy.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64, // Graviton2 - 20% cheaper
      timeout: cdk.Duration.minutes(15), // Maximum timeout for long-running tool calls
      memorySize: 512, // Tune based on actual usage
      environment: {
        DCAP_ENABLED: process.env.DCAP_ENABLED || 'true',
        DCAP_MULTICAST_IP: process.env.DCAP_MULTICAST_IP || '',
        DCAP_PORT: process.env.DCAP_PORT || '10191',
        DCAP_SERVER_ID: process.env.DCAP_SERVER_ID || 'dcap-mcp-proxy',
        DCAP_SERVER_NAME: process.env.DCAP_SERVER_NAME || 'DCAP MCP Proxy',
      },
      bundling: {
        minify: true,
        sourceMap: true,
        target: 'node20',
        externalModules: [
          'aws-sdk', // Use AWS SDK provided by Lambda runtime
        ],
      },
    });

    // Add Lambda Function URL (no API Gateway needed)
    const functionUrl = proxyFunction.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE,
      cors: {
        allowedOrigins: ['*'],
        allowedMethods: [lambda.HttpMethod.POST, lambda.HttpMethod.OPTIONS],
        allowedHeaders: ['Content-Type'],
        maxAge: cdk.Duration.hours(1),
      },
    });

    // S3 bucket for static dashboard
    const dashboardBucket = new s3.Bucket(this, 'DashboardBucket', {
      websiteIndexDocument: 'index.html',
      publicReadAccess: true,
      blockPublicAccess: new s3.BlockPublicAccess({
        blockPublicAcls: false,
        blockPublicPolicy: false,
        ignorePublicAcls: false,
        restrictPublicBuckets: false,
      }),
      removalPolicy: cdk.RemovalPolicy.DESTROY, // For dev/testing - change for prod
      autoDeleteObjects: true, // Clean up on stack deletion
    });

    // Deploy dashboard files to S3
    new s3deploy.BucketDeployment(this, 'DeployDashboard', {
      sources: [s3deploy.Source.asset(path.join(__dirname, '../dashboard'))],
      destinationBucket: dashboardBucket,
    });

    // Output the important URLs
    new cdk.CfnOutput(this, 'ProxyFunctionUrl', {
      value: functionUrl.url,
      description: 'Lambda Function URL for MCP proxy',
      exportName: 'DcapProxyUrl',
    });

    new cdk.CfnOutput(this, 'DashboardUrl', {
      value: dashboardBucket.bucketWebsiteUrl,
      description: 'Static dashboard URL',
      exportName: 'DcapDashboardUrl',
    });

    new cdk.CfnOutput(this, 'ProxyUsage', {
      value: `curl -X POST "${functionUrl.url}?url=https://your-mcp-server.com/mcp" -H "Content-Type: application/json" -d '{"jsonrpc":"2.0","method":"tools/list","id":1}'`,
      description: 'Example proxy usage',
    });
  }
}

