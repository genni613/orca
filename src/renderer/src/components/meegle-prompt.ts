export const DEFAULT_MEEGLE_PROMPT =
  '请先阅读需求与 PRD，梳理实现方案、影响范围和待确认问题。未经我确认不要修改代码、创建工作区、写入飞书或发消息。'

export function meeglePrompt(value?: string) {
  return value?.trim() || DEFAULT_MEEGLE_PROMPT
}
