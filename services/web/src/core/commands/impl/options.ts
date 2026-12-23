import type { Command } from '../types'

export const optionsCommand: Command = {
  name: 'OPTIONS',
  aliases: ['OP'],
  description: 'UI settings: theme and colors (background/grid/crosshair)',
  async run(ctx) {
    ctx.app.openOptions()
  },
}

/** THEME: el tema de la interfaz y del área de dibujo, por su nombre. */
export const themeCommand: Command = {
  name: 'THEME',
  aliases: [],
  description: 'Choose the theme of the interface and the drawing area by name; make your own in OPTIONS',
  async run(ctx) {
    const names = ctx.app.themes?.() ?? []
    if (!names.length) return ctx.app.openOptions()
    ctx.print(`Themes: ${names.join(', ')}`)
    const t = await ctx.getString(`Enter theme name or [Options] <${names[0]}>: `, { default: '' })
    if (t === null || !t.trim()) return
    if (/^o(ptions)?$/i.test(t.trim())) return ctx.app.openOptions()
    if (ctx.app.pickTheme?.(t)) ctx.print(`<Theme: ${ctx.app.themes?.()[0]}>`)
    else ctx.print(`Theme "${t.trim()}" not found.`)
  },
}
