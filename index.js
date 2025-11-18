const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const { completable } = require('@modelcontextprotocol/sdk/server/completable.js');
const { request } = require('graphql-request');

// Supported chains → Goldsky subgraph endpoints
const CHAIN_ENDPOINTS = {
  mainnet: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-mainnet/latest/gn',
  base: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-base/latest/gn',
  arbitrum: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-arbitrum/latest/gn',
  optimism: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-optimism/latest/gn',
  berachain: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-berachain/latest/gn',
  sonic: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-sonic/latest/gn',
  swell: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-swell/latest/gn',
  bob: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-bob/latest/gn',
  avalanche: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-avalanche/latest/gn',
  unichain: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-unichain/latest/gn',
  ink: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-ink/latest/gn',
  bsc: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-bsc/latest/gn',
  hyperevm: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-hyperevm/latest/gn',
  gnosis: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-gnosis/latest/gn',
  worldchain: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-worldchain/latest/gn',
  tac: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-tac/latest/gn',
  plasma: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-plasma/latest/gn',
  mantle: 'https://api.goldsky.com/api/public/project_cm4iagnemt1wp01xn4gh1agft/subgraphs/euler-v2-mantle/latest/gn',
};

const SUPPORTED_CHAINS = Object.keys(CHAIN_ENDPOINTS);

const server = new McpServer({
  name: 'euler-vaults-mcp',
  version: '1.3.0',
});

/* =============================================================================
   Tool 1: Get single vault details
   ========================================================================== */
server.registerTool(
  'get_vault_data',
  {
    title: 'Get Euler V2 Vault Details',
    description: 'Fetch complete real-time data for any Euler V2 vault',
    inputSchema: z.object({
      chain: completable(
        z.string().toLowerCase().refine(c => SUPPORTED_CHAINS.includes(c)),
        v => SUPPORTED_CHAINS.filter(c => c.startsWith(v.toLowerCase()))
      ),
      address: z.string().regex(/^0x[a-fA-F0-9]{40}$/i).transform(a => a.toLowerCase()),
    }),
  },
  async ({ chain, address }) => {
    const endpoint = CHAIN_ENDPOINTS[chain];
    if (!endpoint) return { content: [{ type: 'text', text: `Unsupported chain: ${chain}` }], isError: true };

    const query = `
      query GetVault($id: ID!) {
        eulerVault(id: $id) {
          id name symbol decimals asset oracle supplyCap borrowCap
          state { totalShares totalBorrows cash supplyApy borrowApy timestamp }
        }
      }
    `;

    try {
      const data = await request(endpoint, query, { id: address });
      const vault = data.eulerVault;
      if (!vault) {
        return { content: [{ type: 'text', text: `Vault not found on ${chain}` }] };
      }

      const s = vault.state || {};
      const dec = Number(vault.decimals || 18);
      const divisor = 10 ** dec;
      const format = n => n ? (Number(n) / divisor).toFixed(4) : '0';

      const pretty = `
# Euler V2 Vault • ${chain.toUpperCase()}

**Address** \`${address}\`  
**Name** ${vault.name} (**${vault.symbol}**)  
**Underlying** \`${vault.asset}\`  
**Decimals** ${dec}

### Real-Time Stats
- Total Shares: ${format(s.totalShares)}
- Total Borrows: ${format(s.totalBorrows)}
- Cash: ${format(s.cash)}
- Supply APY: ${s.supplyApy ? (Number(s.supplyApy) / 1e25).toFixed(4) : '—'}%
- Borrow APY: ${s.borrowApy ? (Number(s.borrowApy) / 1e25).toFixed(4) : '—'}%

[Open in App →](https://app.euler.finance/vault/${address}?chain=${chain})
      `.trim();

      return { content: [{ type: 'text', text: pretty }], structuredContent: { found: true, vault } };
    } catch (err) {
      const msg = err.response?.errors?.[0]?.message || err.message || 'Network error';
      return { content: [{ type: 'text', text: `Query failed: ${msg}` }], isError: true };
    }
  }
);

/* =============================================================================
   Tool 2: List vaults by underlying asset → returns a Markdown table
   ========================================================================== */
server.registerTool(
  'list_vaults',
  {
    title: 'List Euler V2 Lending Vaults by Underlying Asset',
    description: 'Returns all lending vaults for a given underlying asset address in a clean Markdown table (real-time TVL, APY, Cap)',
    inputSchema: z.object({
      chain: completable(
        z.string().toLowerCase().refine(c => SUPPORTED_CHAINS.includes(c)),
        v => SUPPORTED_CHAINS.filter(c => c.startsWith(v.toLowerCase()))
      ).default('mainnet'),
      asset: z.string()
        .trim()
        .regex(/^0x[a-fA-F0-9]{40}$/i, 'Please enter a valid asset address (0x...)')
        .transform(a => a.toLowerCase())
        .describe('Underlying asset contract address (e.g. USDC: 0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48)'),
    }),
  },
  async ({ chain, asset }) => {
    const endpoint = CHAIN_ENDPOINTS[chain];
    if (!endpoint) return { content: [{ type: 'text', text: `Unsupported chain: ${chain}` }], isError: true };

    const query = `
      query ListVaultsByUnderlying {
        eulerVaults(
          where: { asset: "${asset}" }
          first: 100
          orderBy: state__cash
          orderDirection: desc
        ) {
          id
          name
          symbol
          decimals
          supplyCap
          state {
            totalShares
            totalBorrows
            cash
            supplyApy
            borrowApy
          }
        }
      }
    `;

    try {
      const data = await request(endpoint, query);
      const vaults = data.eulerVaults || [];

      if (vaults.length === 0) {
        return { content: [{ type: 'text', text: `No lending vaults found on **${chain.toUpperCase()}** for underlying asset \`${asset}\`` }] };
      }

      // Build Markdown table
      let table = `| # | Vault Name | TVL (M) | Supply APY | Borrow APY |  Address |\n` +
                  `|---|------------|---------|------------|------------|---------|\n`;

      vaults.forEach((v, i) => {
        const dec = Number(v.decimals || 18);
        const divisor = 10 ** dec;

        const cash = Number(v.state?.cash || 0) / divisor;
        const borrows = Number(v.state?.totalBorrows || 0) / divisor;
        const tvl = (cash + borrows) / 1_000_000; // millions

        const supplyApy = v.state?.supplyApy ? (Number(v.state.supplyApy) / 1e25).toFixed(2) + '%' : '—';
        const borrowApy = v.state?.borrowApy ? (Number(v.state.borrowApy) / 1e25).toFixed(2) + '%' : '—';
        const shortAddr = v.id.slice(0, 8) + '…' + v.id.slice(-6);

        table += `| ${i + 1} | **${v.name}** | ${tvl.toFixed(2)} | ${supplyApy} | ${borrowApy}  | \`${shortAddr}\` |\n`;
      });

      const header = `# Euler V2 Lending Vaults for Asset \`${asset}\` on ${chain.toUpperCase()}\n\n` +
                     `${vaults.length} vault(s) found (sorted by TVL)\n\n`;

      const text = header + table;

      return {
        content: [{ type: 'text', text }],
        structuredContent: {
          chain,
          asset,
          count: vaults.length,
          vaults: vaults.map(v => {
            const dec = Number(v.decimals || 18);
            const divisor = 10 ** dec;
            const tvl = (Number(v.state?.cash || 0) + Number(v.state?.totalBorrows || 0)) / divisor / 1_000_000;
            return {
              address: v.id,
              name: v.name,
              tvl_millions: tvl,
              supplyApy: v.state?.supplyApy ? Number(v.state.supplyApy) / 1e25 : null,
              borrowApy: v.state?.borrowApy ? Number(v.state.borrowApy) / 1e15 : null,
            };
          }),
        },
      };
    } catch (err) {
      const msg = err.response?.errors?.[0]?.message || err.message || 'Network error';
      return { content: [{ type: 'text', text: `Query failed: ${msg}` }], isError: true };
    }
  }
);

/* =============================================================================
   Start stdio server
   ========================================================================== */
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});