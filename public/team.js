// Fictional people. The tool labels describe the scenarios, not API providers.
export const team = {
  product: {
    name: '组织者',
    role: '定安排',
    tool: 'WorkBuddy',
    agentId: 'workbuddy',
    color: '#2a67db',
    tint: '#4f8dff',
  },
  dev: {
    name: '新同事',
    role: '问周会',
    tool: 'Claude',
    agentId: 'claude',
    color: '#088777',
    tint: '#1cada7',
  },
  ops: {
    name: '部门助理',
    role: '写通知',
    tool: 'ChatGPT',
    agentId: 'chatgpt',
    color: '#6550cd',
    tint: '#8976eb',
  },
}
export const members = Object.keys(team)
