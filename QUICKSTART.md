# DCAP MCP Proxy - Quick Start

**DCAP v2.6 Implementation** - See [specification](https://github.com/boorich/dcap)

## Deploy in 5 Minutes

### 1. Install Dependencies
```bash
cd cdk
npm install
```

### 2. Configure AWS Credentials
```bash
aws configure
# Enter your AWS Access Key ID, Secret Key, and region
```

### 3. Bootstrap CDK (First Time Only)
```bash
npx cdk bootstrap
```

### 4. Deploy
```bash
npx cdk deploy
```

### 5. Test
After deployment, you'll see output like:

```
Outputs:
DcapProxyStack.ProxyFunctionUrl = https://abc123xyz.lambda-url.us-east-1.on.aws/
DcapProxyStack.DashboardUrl = http://dcap-proxy-dashboard.s3-website-us-east-1.amazonaws.com/
```

Test the proxy:

```bash
curl -X POST "https://abc123xyz.lambda-url.us-east-1.on.aws/?url=https://your-mcp-server.com/mcp" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","method":"tools/list","id":1}'
```

## Configure DCAP Broadcasting

Set environment variables before deploying:

```bash
export DCAP_ENABLED=true
export DCAP_MULTICAST_IP=239.255.0.1  # Your UDP target
export DCAP_PORT=10191

npx cdk deploy
```

Or update after deployment:

```bash
aws lambda update-function-configuration \
  --function-name DcapProxyStack-ProxyFunction* \
  --environment "Variables={DCAP_ENABLED=true,DCAP_MULTICAST_IP=239.255.0.1,DCAP_PORT=10191}"
```

## Listen for DCAP Messages

```python
# listener.py
import socket, json

sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
sock.bind(("0.0.0.0", 10191))

print("Listening...")
while True:
    data, _ = sock.recvfrom(4096)
    msg = json.loads(data)
    print(f"{msg['tool']}: {msg['exec_ms']}ms - {'✅' if msg['success'] else '❌'}")
```

```bash
python listener.py
```

## Clean Up

```bash
npx cdk destroy
```

That's it! 🎉

## Learn More

- [DCAP v2.6 Specification](https://github.com/boorich/dcap) - Dynamic Capability Acquisition Protocol
- [Full Documentation](./README.md)

