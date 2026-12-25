// Fictional people. The tool labels describe the scenarios, not API providers.
export const team = {
  product: {
    name: '林夏',
    role: '产品',
    tool: 'WorkBuddy',
    agentId: 'workbuddy',
    color: '#2a67db',
    tint: '#4f8dff',
  },
  dev: {
    name: '陈屿',
    role: '开发',
    tool: 'Claude Code',
    agentId: 'claude-code',
    color: '#088777',
    tint: '#1cada7',
  },
  ops: {
    name: '苏晴',
    role: '运营',
    tool: 'ChatGPT',
    agentId: 'chatgpt',
    color: '#6550cd',
    tint: '#8976eb',
  },
}
export const members = Object.keys(team)
