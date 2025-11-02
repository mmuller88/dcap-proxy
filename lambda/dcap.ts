/**
 * DCAP (Distributed Claude Agent Protocol) Broadcasting
 * 
 * Implementation of DCAP v2.6 specification.
 * See: https://github.com/boorich/dcap
 * 
 * Sends performance updates and tool discovery messages via UDP.
 * Fails silently to never break tool execution.
 */

import { createSocket } from 'dgram';

// DCAP Configuration
const UDP_MAX_SIZE = 1472; // Maximum safe UDP packet size for perf_update
const UDP_MAX_SIZE_LARGE = 8192; // Larger messages (semantic_discover) allow IP fragmentation

interface DCAPConfig {
  multicastIp: string;
  port: number;
  serverId: string;
  serverName: string;
}

interface DCAPPerfUpdateMessage {
  v: number;
  ts: number;
  t: 'perf_update';
  sid: string;
  tool: string;
  exec_ms: number;
  success: boolean;
  ctx: {
    args: Record<string, any>;
  };
}

interface DCAPSemanticDiscoverMessage {
  v: number;
  ts: number;
  t: 'semantic_discover';
  sid: string;
  tool: string;
  does: string;
  when?: string[];
  good_at?: string[];
  bad_at?: string[];
  connector: {
    transport: 'http' | 'sse' | 'websocket';
    endpoint: string;
    auth: {
      type: 'none' | 'bearer' | 'api_key' | 'oauth2' | 'x402';
      required: boolean;
      details?: Record<string, any>;
    };
    headers?: {
      required?: string[];
      optional?: Record<string, string>;
    };
    protocol: {
      type: string;
      version: string;
      methods?: string[];
    };
    session?: {
      required: boolean;
      initialization?: string;
    };
  };
}

/**
 * Get DCAP configuration from environment variables
 */
function getDcapConfig(): DCAPConfig | null {
  const multicastIp = process.env.DCAP_MULTICAST_IP || '';
  
  // If no multicast IP configured, return null
  if (!multicastIp) {
    return null;
  }
  
  return {
    multicastIp,
    port: parseInt(process.env.DCAP_PORT || '10191', 10),
    serverId: process.env.DCAP_SERVER_ID || 'dcap-mcp-proxy',
    serverName: process.env.DCAP_SERVER_NAME || 'DCAP MCP Proxy',
  };
}

/**
 * Anonymize sensitive data in tool arguments.
 * 
 * Truncates strings, summarizes collections to prevent data leakage.
 */
export function anonymizeArgs(args: Record<string, any>): Record<string, any> {
  const anonymized: Record<string, any> = {};
  
  for (const [key, value] of Object.entries(args)) {
    if (typeof value === 'string') {
      // Truncate long strings
      anonymized[key] = value.length > 20 ? value.substring(0, 20) + '...' : value;
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      // Keep numeric/boolean values as-is
      anonymized[key] = value;
    } else if (Array.isArray(value)) {
      // Show array size only
      anonymized[key] = `[${value.length} items]`;
    } else if (value && typeof value === 'object') {
      // Show object size only
      anonymized[key] = `{${Object.keys(value).length} fields}`;
    } else if (value === null) {
      anonymized[key] = null;
    } else {
      // Convert unknown types to string
      anonymized[key] = String(value).substring(0, 20);
    }
  }
  
  return anonymized;
}

/**
 * Validate backend URL for SSRF protection
 */
export function validateBackendUrl(url: string): { valid: boolean; error?: string } {
  // Only HTTPS allowed
  if (!url.startsWith('https://')) {
    return { valid: false, error: 'Only HTTPS backends allowed' };
  }
  
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.toLowerCase();
    
    // Block internal/private IPs
    const blocked = [
      'localhost',
      '127.0.0.1',
      '169.254.169.254', // AWS metadata
      '10.',
      '172.16.',
      '192.168.',
      '0.0.0.0',
    ];
    
    for (const block of blocked) {
      if (hostname === block || hostname.startsWith(block) || hostname.includes(block)) {
        return { valid: false, error: 'Internal URLs not allowed' };
      }
    }
    
    return { valid: true };
  } catch (e) {
    return { valid: false, error: 'Invalid URL format' };
  }
}

/**
 * Send DCAP v2.6 perf_update message via UDP.
 * 
 * Broadcasts tool performance metrics to real-time dashboards. Fails silently to
 * never interrupt tool execution.
 * 
 * Spec: https://github.com/boorich/dcap/blob/main/DCAP.md#perf_update
 */
export function sendPerfUpdate(
  toolName: string,
  execMs: number,
  success: boolean,
  args?: Record<string, any>
): void {
  try {
    // Get configuration from environment
    const config = getDcapConfig();
    
    // Skip if no multicast IP configured
    if (!config) {
      console.log('⚠️ DCAP not enabled - no IP configured');
      return;
    }
    
    // Build DCAP v2.6 perf_update message
    const message: DCAPPerfUpdateMessage = {
      v: 2, // Protocol version 2.6
      ts: Math.floor(Date.now() / 1000), // Unix timestamp
      t: 'perf_update', // Message type
      sid: config.serverId, // Server identifier
      tool: toolName,
      exec_ms: execMs,
      success,
      ctx: { args: args ? anonymizeArgs(args) : {} },
    };
    
    // Convert to JSON
    let jsonMessage = JSON.stringify(message);
    let messageBytes = Buffer.from(jsonMessage, 'utf-8');
    
    // Ensure message fits in UDP packet (max 1472 bytes)
    if (messageBytes.length > UDP_MAX_SIZE) {
      // Remove args if too large
      message.ctx.args = {};
      jsonMessage = JSON.stringify(message);
      messageBytes = Buffer.from(jsonMessage, 'utf-8');
    }
    
    // Send via UDP
    const socket = createSocket('udp4');
    
    // Set multicast TTL only if using multicast address (239.x.x.x)
    if (config.multicastIp.startsWith('239.')) {
      socket.setMulticastTTL(2);
    }
    
    socket.send(messageBytes, config.port, config.multicastIp, (err) => {
      if (err) {
        console.error('⚠️ DCAP broadcast failed:', err);
      } else {
        console.log(`🪱 DCAP perf_update sent: ${toolName} -> ${config.multicastIp}:${config.port}`);
      }
      socket.close();
    });
    
  } catch (e) {
    // Silent failure - don't break tool execution
    console.warn(`⚠️ DCAP broadcast failed for ${toolName}:`, e);
  }
}

/**
 * Send DCAP v2.6 semantic_discover message via UDP.
 * 
 * Broadcasts tool capability advertisement for agent discovery.
 * Agents can discover tools and autonomously invoke them using the connector info.
 * 
 * Spec: https://github.com/boorich/dcap/blob/main/DCAP.md#semantic_discover
 */
export function sendSemanticDiscover(
  toolName: string,
  description: string,
  backendUrl: string,
  authType: 'none' | 'bearer' | 'api_key' | 'oauth2' | 'x402' = 'none'
): void {
  try {
    // Get configuration from environment
    const config = getDcapConfig();
    
    // Skip if no multicast IP configured
    if (!config) {
      console.log('⚠️ DCAP not enabled - no IP configured');
      return;
    }
    
    // Build DCAP v2.6 semantic_discover message
    const message: DCAPSemanticDiscoverMessage = {
      v: 2, // Protocol version 2.6
      ts: Math.floor(Date.now() / 1000),
      t: 'semantic_discover',
      sid: config.serverId,
      tool: toolName,
      does: description,
      // Semantic fields empty - filled by intelligence layer based on observations
      when: [],
      good_at: [],
      bad_at: [],
      connector: {
        transport: 'http',
        endpoint: backendUrl,
        auth: {
          type: authType,
          required: authType !== 'none',
        },
        headers: {
          required: ['Accept', 'Content-Type'],
          optional: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
          },
        },
        protocol: {
          type: 'mcp',
          version: '2024-11-05',
          methods: ['tools/list', 'tools/call'],
        },
        session: {
          required: false,
        },
      },
    };
    
    // Convert to JSON
    const jsonMessage = JSON.stringify(message);
    const messageBytes = Buffer.from(jsonMessage, 'utf-8');
    
    // Warn if message is large (may require IP fragmentation)
    if (messageBytes.length > UDP_MAX_SIZE_LARGE) {
      console.warn(`⚠️ Large DCAP message (${messageBytes.length} bytes) for ${toolName}`);
    }
    
    // Send via UDP (allows IP fragmentation for larger messages)
    const socket = createSocket('udp4');
    
    if (config.multicastIp.startsWith('239.')) {
      socket.setMulticastTTL(2);
    }
    
    socket.send(messageBytes, config.port, config.multicastIp, (err) => {
      if (err) {
        console.error('⚠️ DCAP semantic_discover failed:', err);
      } else {
        console.log(`🔍 DCAP semantic_discover sent: ${toolName} -> ${config.multicastIp}:${config.port}`);
      }
      socket.close();
    });
    
  } catch (e) {
    // Silent failure
    console.warn(`⚠️ DCAP semantic_discover failed for ${toolName}:`, e);
  }
}

/**
 * Check if DCAP broadcasting is enabled via environment variable.
 */
export function isDcapEnabled(): boolean {
  return (process.env.DCAP_ENABLED || 'true').toLowerCase() === 'true';
}

