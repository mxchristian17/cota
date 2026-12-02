import type { Command } from '../types'
import { agentBridge } from '../../agentBridge'

/**
 * PROMPT (alias AI): abre el panel del agente con el pedido escrito en la caja del mensaje, para revisarlo y mandarlo.
 * Reemplaza al generador de un paso y al pipeline del servidor, ya retirados.
 */
export const promptCommand: Command = {
  name: 'PROMPT',
  aliases: ['AI'],
  description: 'Ask the modeling agent: opens the agent panel with your request written in its message box',
  async run(ctx) {
    const text = await ctx.getString('Describe what to model <just open the agent panel>: ', { default: '' })
    if (text === null) return
    if (!agentBridge.call('prompt', text.trim())) ctx.print('The agent panel needs the drawing window.')
  },
}
