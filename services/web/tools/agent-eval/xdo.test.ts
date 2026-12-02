import { describe, expect, it } from 'vitest'
import { easePath, moveArgs, stepsFor, XdoPointer } from './xdo'

describe('Puntero del sistema (xdotool)', () => {
  it('movimiento suave: arranca y frena despacio y termina exacto', () => {
    const path = easePath({ x: 0, y: 0 }, { x: 100, y: 50 }, 10)
    expect(path).toHaveLength(10)
    expect(path.at(-1)).toEqual({ x: 100, y: 50 })
    const steps = path.map((p, i) => p.x - (i ? path[i - 1].x : 0))
    expect(steps[0]).toBeLessThan(steps[4])
    expect(steps[9]).toBeLessThan(steps[5])
    expect(easePath({ x: 1, y: 1 }, { x: 2, y: 2 }, 0)).toEqual([{ x: 2, y: 2 }])
  })

  it('pasos según la distancia, entre 15 y 54', () => {
    expect(stepsFor({ x: 0, y: 0 }, { x: 10, y: 0 })).toBe(15)
    expect(stepsFor({ x: 0, y: 0 }, { x: 1000, y: 0 })).toBe(40)
    expect(stepsFor({ x: 0, y: 0 }, { x: 5000, y: 0 })).toBe(54)
  })

  it('un solo xdotool por movimiento, con sleep entre puntos', () => {
    expect(moveArgs([{ x: 1, y: 2 }, { x: 3, y: 4 }])).toEqual(['mousemove', '1', '2', 'sleep', '0.017', 'mousemove', '3', '4'])
  })

  it('mueve, hace clic, arrastra y acomoda la ventana', async () => {
    const calls: string[][] = []
    const p = new XdoPointer(async (args) => {
      calls.push(args)
      if (args[0] === 'getmouselocation') return 'X=10\nY=20\nSCREEN=0\nWINDOW=1\n'
      if (args[0] === 'search') return '111\n222\n'
      return ''
    })
    expect(await p.position()).toEqual({ x: 10, y: 20 })
    await p.click({ x: 500, y: 300 })
    expect(calls[1].slice(-3)).toEqual(['mousemove', '500', '300'])
    expect(calls[2]).toEqual(['sleep', '0.12', 'click', '1'])
    expect(await p.position()).toEqual({ x: 500, y: 300 })
    await p.drag({ x: 500, y: 300 }, { x: 800, y: 300 }, 3)
    expect(calls.slice(-3).map((c) => c[0])).toEqual(['mousedown', 'mousemove', 'mouseup'])
    expect(calls.at(-1)).toEqual(['mouseup', '3'])
    await p.doubleClick({ x: 800, y: 300 }, 2)
    expect(calls.at(-1)).toEqual(['sleep', '0.1', 'click', '--repeat', '2', '--delay', '120', '2'])
    await p.fitWindow({ width: 1920, height: 1080 })
    expect(calls.slice(-2)).toEqual([
      ['windowsize', '111', '1920', '1080', 'windowmove', '111', '0', '0'],
      ['windowsize', '222', '1920', '1080', 'windowmove', '222', '0', '0'],
    ])
    expect(calls.filter((c) => c[0] === 'getmouselocation')).toHaveLength(1)
  })

  it('xdotool real en una pantalla inexistente falla con un error claro', async () => {
    const p = XdoPointer.forDisplay({ ...process.env, DISPLAY: ':65000' })
    await expect(p.position()).rejects.toThrow()
  })
})
