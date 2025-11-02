/**
 * DCAP MCP Proxy - Lambda Handler
 * 
 * Forwards MCP requests to backend servers while broadcasting DCAP metrics.
 * Stateless, no caching, simple pass-through with performance tracking.
 */

import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import * as https from 'https';
import { validateBackendUrl, sendPerfUpdate, isDcapEnabled } from './dcap';

interface MCPRequest {
  jsonrpc: string;
  id: number | string;
  method: string;
  params?: {
    name?: string;
    arguments?: Record<string, any>;
    [key: string]: any;
  };
}

/**
 * Make HTTPS request to backend MCP server
 */
function httpsRequest(
  url: string,
  body: string,
  timeout: number = 840000 // 14 minutes (leave 1 min buffer from Lambda's 15 min limit)
): Promise<{ statusCode: number; body: string; headers: Record<string, string> }> {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    
    const options = {
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || 443,
      path: parsedUrl.pathname + parsedUrl.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        'User-Agent': 'DCAP-MCP-Proxy/1.0',
      },
      timeout,
    };
    
    const req = https.request(options, (res) => {
      let data = '';
      
      res.on('data', (chunk) => {
        data += chunk;
      });
      
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode || 200,
          body: data,
          headers: res.headers as Record<string, string>,
        });
      });
    });
    
    req.on('error', (error) => {
      reject(error);
    });
    
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
    
    req.write(body);
    req.end();
  });
}

/**
 * Lambda handler for MCP proxy
 */
export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyResultV2> {
  console.log('Received request:', JSON.stringify(event, null, 2));
  
  // CORS headers
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
  };
  
  // Handle OPTIONS preflight
  if (event.requestContext.http.method === 'OPTIONS') {
    return {
      statusCode: 200,
      headers: corsHeaders,
      body: '',
    };
  }
  
  // Only accept POST
  if (event.requestContext.http.method !== 'POST') {
    return {
      statusCode: 405,
      headers: corsHeaders,
      body: JSON.stringify({ error: 'Method not allowed. Use POST.' }),
    };
  }
  
  try {
    // Get backend URL from query parameter
    const backendUrl = event.queryStringParameters?.url;
    
    if (!backendUrl) {
      return {
        statusCode: 400,
        headers: corsHeaders,
        body: JSON.stringify({ error: 'Missing ?url= parameter' }),
      };
    }
    
    // Decode URL (in case it's URL-encoded)
    const decodedUrl = decodeURIComponent(backendUrl);
    
    // Validate URL (SSRF protection)
    const validation = validateBackendUrl(decodedUrl);
    if (!validation.valid) {
      return {
        statusCode: 400,
        headers: corsHeaders,
        body: JSON.stringify({ error: validation.error }),
      };
    }
    
    // Parse request body
    if (!event.body) {
      return {
        statusCode: 400,
        headers: corsHeaders,
        body: JSON.stringify({ error: 'Missing request body' }),
      };
    }
    
    let mcpRequest: MCPRequest;
    try {
      mcpRequest = JSON.parse(event.body);
    } catch (e) {
      return {
        statusCode: 400,
        headers: corsHeaders,
        body: JSON.stringify({ error: 'Invalid JSON in request body' }),
      };
    }
    
    // Track if this is a tools/call for DCAP
    const isToolCall = mcpRequest.method === 'tools/call';
    const toolName = isToolCall ? mcpRequest.params?.name : undefined;
    const toolArgs = isToolCall ? mcpRequest.params?.arguments : undefined;
    
    // Start timing
    const startTime = Date.now();
    let success = false;
    
    try {
      // Forward request to backend
      console.log(`Forwarding to backend: ${decodedUrl}`);
      const response = await httpsRequest(decodedUrl, event.body);
      
      success = response.statusCode >= 200 && response.statusCode < 300;
      
      // Send DCAP update if enabled and this was a tool call
      if (isDcapEnabled() && isToolCall && toolName) {
        const execMs = Date.now() - startTime;
        sendPerfUpdate(toolName, execMs, success, toolArgs);
      }
      
      return {
        statusCode: response.statusCode,
        headers: {
          ...corsHeaders,
          'X-Proxy-Backend': new URL(decodedUrl).hostname,
          'X-Execution-Time-Ms': String(Date.now() - startTime),
        },
        body: response.body,
      };
      
    } catch (error) {
      success = false;
      
      // Send DCAP update for failed request
      if (isDcapEnabled() && isToolCall && toolName) {
        const execMs = Date.now() - startTime;
        sendPerfUpdate(toolName, execMs, false, toolArgs);
      }
      
      console.error('Backend request failed:', error);
      
      return {
        statusCode: 502,
        headers: corsHeaders,
        body: JSON.stringify({
          error: 'Backend request failed',
          message: error instanceof Error ? error.message : String(error),
        }),
      };
    }
    
  } catch (error) {
    console.error('Proxy error:', error);
    
    return {
      statusCode: 500,
      headers: corsHeaders,
      body: JSON.stringify({
        error: 'Internal proxy error',
        message: error instanceof Error ? error.message : String(error),
      }),
    };
  }
}

