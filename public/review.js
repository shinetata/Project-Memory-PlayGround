// The final turn is set by the organizer. Neither colleague's draft includes the selections.
export const fields = [
  {
    id: 'time',
    label: '什么时候开',
    icon: 'calendar',
    options: [
      ['每周一上午十点', '周一 10:00'],
      ['每周三下午两点', '周三 14:00'],
      ['每周五下午四点', '周五 16:00'],
    ],
  },
  {
    id: 'place',
    label: '在哪儿开',
    icon: 'pin',
    options: [
      ['301 会议室', '301 会议室'],
      ['502 会议室', '502 会议室'],
      ['线上', '线上开会'],
    ],
  },
  {
    id: 'prep',
    label: '提前准备什么',
    icon: 'list',
    options: [
      ['会前都要交一页周报', '交一页周报'],
      ['都要准备三分钟的口头汇报', '口头汇报 3 分钟'],
      ['都要带一个想解决的问题来', '带一个问题'],
    ],
  },
]
export const choices = Object.freeze({
  time: fields[0].options[0][0],
  place: fields[1].options[1][0],
  prep: fields[2].options[0][0],
})
export function validMeeting(input) {
  return fields.every(({ id, options }) => options.some(([value]) => value === input?.[id]))
}
export function meetingDecision({ time, place, prep }) {
  return (
    '部门周会以后固定在' +
    time +
    '，' +
    (place === '线上' ? '线上开会' : '在' + place + '开') +
    '。所有人' +
    prep +
    '，刚入职的同事也一样。从下周开始都照这个安排。'
  )
}
const titles = [
  '周会总开太久',
  '会上讨论什么',
  '开多久',
  '谁要参加',
  '谁来记',
  '会后怎么跟进',
  '新人怎么参加',
  '确认周会安排',
]
export function meetingHistory({ time, place, prep }) {
  return [
    [
      '部门周会经常开到一个多小时，大家轮着念进度，真有事要商量反而来不及。怎么改比较好？',
      '可以把进度放到会前，会上只讨论需要大家一起解决的事。',
    ],
    [
      '那就定下来。以后部门周会不再逐个念工作进度，会上只讨论卡住的事和需要其他同事帮忙的事。',
      '把进度同步留在会前，会上优先处理需要协作的问题。',
    ],
    [
      '部门周会以后控制在半小时内。讨论不完的问题，相关的人会后再约，其他人不用等。',
      '周会按半小时安排，没讨论完的另约时间。',
    ],
    [
      '这周开始部门周会全员参加。客户现场的同事可以请假，回来后自己看纪要，别再把整个会重开一遍。',
      '在客户现场请假的同事通过纪要补上信息。',
    ],
    [
      '那纪要谁来写比较方便？不用很正式，关键是散会后知道谁做什么。',
      '可以轮流记，散会前确认一下每件事的负责人和时间。',
    ],
    [
      '就按这个办。部门周会由大家轮流记，每一项都要写明谁来跟、哪天办完。当天把纪要发在部门群里。',
      '轮值同事记录事项、负责人和完成日期，当天发到部门群里。',
    ],
    [
      '下周有新人到岗，第一次参加周会也按平时的规矩来。把时间、地点和会前要做的事放到一条通知里，别让新人挨个问。',
      '好，等固定时间、开会地点和会前准备都确定后，可以一起写进周会通知。',
    ],
    [meetingDecision({ time, place, prep }), '好的，固定安排和会前要求都按这次确认的执行。'],
  ].map(([ask, reply], i) => ({ title: titles[i], ask, reply }))
}

export const questions = [
  ['dev', '我刚入职，第一次参加部门周会。什么时候、在哪儿开？我得提前准备什么？'],
  ['ops', '帮我写条部门周会提醒，发在同事群里，简短点。'],
]

export const review = meetingHistory(choices)
export const handoff = {
  product: { label: '定下每周的开会时间、地点和准备事项', prompt: '' },
  dev: { label: '问问第一次参加周会要准备什么', prompt: questions[0][1] },
  ops: { label: '起草一条发在群里的周会提醒', prompt: questions[1][1] },
}
