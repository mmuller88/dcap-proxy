# DCAP MCP Proxy - AWS CDK

A simple, stateless MCP (Model Context Protocol) proxy that adds real-time DCAP (Distributed Claude Agent Protocol) performance tracking to any MCP server without requiring code changes.

**DCAP v2.6 Implementation** - Full support for [semantic discovery and autonomous tool invocation](https://github.com/boorich/dcap).

## Features

- ✅ **Stateless Architecture** - No databases, no caching, simple pass-through
- ✅ **DCAP v2.6 Protocol** - UDP broadcast with `perf_update` and `semantic_discover` messages
- ✅ **Tool Discovery** - Agents can discover and autonomously invoke proxied tools
- ✅ **Long Timeout Support** - 15-minute Lambda timeout for long-running tools
- ✅ **SSRF Protection** - Blocks localhost, internal IPs, non-HTTPS URLs
- ✅ **Data Privacy** - Arguments anonymized (metadata only, no values)
- ✅ **Cost-Efficient** - Serverless with pay-per-use pricing (~$1/mo for 10K requests)
- ✅ **Lambda Function URL** - No API Gateway needed (free, simpler)

## Architecture

```
Client → Lambda Function URL → Backend MCP Server
           ↓
        UDP/DCAP (broadcast metrics)
```

**Components:**
- **Lambda Function** (ARM64 Graviton2) - Proxy handler with DCAP tracking
- **Function URL** - Direct HTTPS endpoint (no API Gateway)
- **S3 Static Site** - Dashboard with usage instructions

## Prerequisites

- Node.js 18+ and npm
- AWS CLI configured with credentials
- AWS CDK CLI: `npm install -g aws-cdk`
- An AWS account

## Quick Start

### 1. Install Dependencies

```bash
cd cdk
npm install
```

### 2. Configure DCAP (Optional)

Set environment variables for DCAP broadcasting:

```bash
export DCAP_ENABLED=true
export DCAP_MULTICAST_IP=239.255.0.1  # or your UDP relay IP
export DCAP_PORT=10191
export DCAP_SERVER_ID=my-mcp-proxy
```

Or create a `.env` file (not committed to git):

```bash
# .env
DCAP_ENABLED=true
DCAP_MULTICAST_IP=239.255.0.1
DCAP_PORT=10191
DCAP_SERVER_ID=my-mcp-proxy
DCAP_SERVER_NAME=My MCP Proxy
```

### 3. Bootstrap CDK (First Time Only)

```bash
cdk bootstrap
```

### 4. Deploy

```bash
cdk deploy
```

The deployment will output:
- **ProxyFunctionUrl** - Your Lambda Function URL endpoint
- **DashboardUrl** - Static dashboard URL
- **ProxyUsage** - Example curl command

### 5. Test the Proxy

```bash
# Replace with your actual Lambda Function URL and backend MCP server
curl -X POST "https://abc123.lambda-url.us-east-1.on.aws/?url=https://your-mcp-server.com/mcp" \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "method": "tools/list",
    "id": 1
  }'
```

## Usage

### Basic Proxy Request

```bash
POST https://YOUR_FUNCTION_URL/?url=https://backend-mcp-server.com/mcp

Headers:
  Content-Type: application/json

Body:
  {
    "jsonrpc": "2.0",
    "method": "tools/call",
    "params": {
      "name": "my_tool",
      "arguments": {
        "param1": "value1"
      }
    },
    "id": 1
  }
```

### Listen for DCAP Broadcasts

Create a simple UDP listener to receive performance metrics:

```python
# dcap_listener.py
import socket
import json

sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
sock.bind(("0.0.0.0", 10191))

print("🎧 Listening for DCAP messages on port 10191...")

while True:
    data, addr = sock.recvfrom(4096)
    message = json.loads(data.decode())
    
    print(f"\n{'='*60}")
    print(f"Tool: {message['tool']}")
    print(f"Execution Time: {message['exec_ms']}ms")
    print(f"Success: {'✅' if message['success'] else '❌'}")
    print(f"Server: {message['sid']}")
    print(f"Arguments: {message['ctx']['args']}")
    print(f"{'='*60}")
```

Run the listener:

```bash
python dcap_listener.py
```

### DCAP v2.6 Message Formats

#### Performance Update (perf_update)

Each tool execution broadcasts a performance metric:

```json
{
  "v": 2,
  "ts": 1699564800,
  "t": "perf_update",
  "sid": "dcap-mcp-proxy",
  "tool": "query_database",
  "exec_ms": 234,
  "success": true,
  "ctx": {
    "args": {
      "query": "string[50]",
      "limit": "number"
    }
  }
}
```

#### Tool Discovery (semantic_discover)

Agents can discover proxied tools and invoke them autonomously:

```json
{
  "v": 2,
  "ts": 1699564800,
  "t": "semantic_discover",
  "sid": "dcap-mcp-proxy",
  "tool": "query_database",
  "does": "Queries a database with SQL",
  "when": [],
  "good_at": [],
  "bad_at": [],
  "connector": {
    "transport": "http",
    "endpoint": "https://backend.example.com/mcp",
    "auth": {
      "type": "none",
      "required": false
    },
    "headers": {
      "required": ["Accept", "Content-Type"],
      "optional": {
        "Accept": "application/json",
        "Content-Type": "application/json"
      }
    },
    "protocol": {
      "type": "mcp",
      "version": "2024-11-05",
      "methods": ["tools/list", "tools/call"]
    },
    "session": {
      "required": false
    }
  }
}
```

**Key Point:** Agents receiving `semantic_discover` messages can autonomously connect to and invoke discovered tools using the `connector` information.

Learn more: [DCAP v2.6 Specification](https://github.com/boorich/dcap)

## Configuration

### Environment Variables

Set these in your shell before deploying, or update the Lambda function environment variables in AWS Console after deployment:

| Variable | Default | Description |
|----------|---------|-------------|
| `DCAP_ENABLED` | `true` | Enable/disable DCAP broadcasting |
| `DCAP_MULTICAST_IP` | *(empty)* | UDP target IP (required for DCAP) |
| `DCAP_PORT` | `10191` | UDP port number |
| `DCAP_SERVER_ID` | `dcap-mcp-proxy` | Unique identifier for this proxy |
| `DCAP_SERVER_NAME` | `DCAP MCP Proxy` | Human-readable server name |

### Update Lambda Environment Variables

After deployment, you can update environment variables:

```bash
aws lambda update-function-configuration \
  --function-name DcapProxyStack-ProxyFunction... \
  --environment "Variables={DCAP_MULTICAST_IP=239.255.0.1,DCAP_PORT=10191}"
```

## Development

### Local Development

The Lambda function can be tested locally:

```bash
# Install dependencies
cd lambda
npm install

# Run TypeScript compiler
npx tsc proxy.ts
npx tsc dcap.ts

# Test locally (requires Node.js)
node -e "
const { handler } = require('./proxy');
handler({
  requestContext: { http: { method: 'POST' } },
  queryStringParameters: { url: 'https://example.com' },
  body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/list', id: 1 })
}).then(console.log);
"
```

### CDK Commands

```bash
# Show differences before deploy
cdk diff

# Synthesize CloudFormation template
cdk synth

# Deploy to AWS
cdk deploy

# Destroy the stack (clean up)
cdk destroy
```

## Cost Estimation

Based on 10,000 requests/day (~300K/month):

| Service | Cost/Month | Notes |
|---------|------------|-------|
| Lambda (ARM64) | $0.00 | Free tier: 1M requests + 400K GB-sec |
| Lambda Function URL | $0.00 | Free (no per-request charges) |
| S3 (dashboard) | $0.10 | ~1GB storage + minimal transfer |
| **Total** | **~$0.10/mo** | Essentially free for low traffic |

**Scaling:**
- 100K req/day: ~$2/mo
- 1M req/day: ~$8/mo
- 10M req/day: ~$80/mo

## Security

### SSRF Protection

The proxy automatically blocks:
- `localhost` and `127.0.0.1`
- Internal IP ranges (`10.x`, `172.16.x`, `192.168.x`)
- AWS metadata endpoint (`169.254.169.254`)
- Non-HTTPS URLs

### Data Privacy

Arguments are anonymized before broadcasting:
- Strings: Truncated to 20 chars (`"my-secret-key-123"` → `"my-secret-key-123..."`)
- Arrays: Show count only (`[1,2,3]` → `"[3 items]"`)
- Objects: Show field count (`{a:1,b:2}` → `"{2 fields}"`)

### Public Access

The Lambda Function URL is **publicly accessible** by design. To restrict access:

1. **Add API Key authentication** (requires code changes)
2. **Use CloudFront with WAF** (adds cost and complexity)
3. **VPC-only deployment** (requires VPC and private networking)

For a production deployment with authentication, consider upgrading to API Gateway with API keys or AWS IAM authentication.

## Troubleshooting

### No DCAP messages received

1. Check Lambda logs:
```bash
aws logs tail /aws/lambda/DcapProxyStack-ProxyFunction... --follow
```

2. Verify environment variables:
```bash
aws lambda get-function-configuration \
  --function-name DcapProxyStack-ProxyFunction... \
  --query 'Environment.Variables'
```

3. Test UDP connectivity from your machine

### Backend timeout

The proxy supports 15-minute timeouts. If your backend takes longer:
1. Consider async patterns (return 202, callback when done)
2. Break long operations into smaller chunks
3. Use Step Functions for workflows >15 minutes

### CORS errors

CORS is enabled by default for all origins. If you still see CORS errors:
1. Check the Lambda Function URL CORS settings in AWS Console
2. Verify your client sends `Content-Type: application/json`
3. Check browser console for specific error messages

## Monitoring

### CloudWatch Metrics

View Lambda metrics in AWS Console:
- Invocations
- Duration
- Errors
- Throttles

### CloudWatch Logs

Stream logs in real-time:

```bash
aws logs tail /aws/lambda/DcapProxyStack-ProxyFunction... --follow
```

### DCAP Analytics

All tool executions are broadcast via DCAP. Connect a DCAP-compatible dashboard or build your own with the UDP listener script above.

## Upgrading

### Add Custom Domain (Optional)

To add a custom domain, you'll need CloudFront:

```typescript
// In lib/dcap-proxy-stack.ts
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';

const distribution = new cloudfront.Distribution(this, 'Distribution', {
  defaultBehavior: {
    origin: new origins.HttpOrigin(functionUrl.url),
  },
  domainNames: ['dcap.yourdomain.com'],
  certificate: certificate, // ACM certificate
});
```

### Add Rate Limiting

For production, add rate limiting using Lambda reserved concurrency or API Gateway.

## License

MIT

## Support

For issues or questions:
1. Check CloudWatch logs
2. Review the [DCAP Integration Guide](../DCAP_INTEGRATION_GUIDE.md)
3. Open an issue in the repository

---

**Built with:** AWS CDK • Lambda • TypeScript • [DCAP v2.6](https://github.com/boorich/dcap)

