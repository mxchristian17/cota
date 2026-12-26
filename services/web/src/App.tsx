import { createPortal } from 'react-dom'
import { DimContextMenu } from './ui/DimContextMenu'
import { ContextMenu } from './ui/ContextMenu'
import { ViewGenDialog } from './ui/ViewGenDialog'
import { GeometricToleranceDialog } from './ui/GeometricToleranceDialog'
import { AnnotationSymbolDialog } from './ui/AnnotationSymbolDialog'
import { useEffect, useRef, useState } from 'react'
import { ViewportView } from './ui/ViewportView'
import { FloatingToolbars, ToolbarDialog, ToolbarDock } from './ui/Toolbar'
import { canInstall, enterFullscreen, isPhone, isStandalone, mobileActive, onInstallChange, promptInstall } from './ui/appWindow'
import { FlatshotDialog } from './ui/FlatshotDialog'
import { SolidHistoryPanel } from './ui/SolidHistoryPanel'
import { watchBrowserPrint } from './core/io/printSheet'
import { PlotDialog } from './ui/PlotDialog'
import { QSelectDialog } from './ui/QSelectDialog'
import { AssemblyDialog } from './ui/AssemblyDialog'
import { AnimationPanel } from './ui/AnimationPanel'
import { RenderView } from './ui/render/RenderView'
import { MaterialsPanel } from './ui/render/MaterialsPanel'
import { PartsPanel } from './ui/parts/PartsPanel'
import { useRender } from './store/render'
import './ui/render/render.css'
import { ScriptDialog } from './ui/ScriptDialog'
import { AgentPanel } from './ui/AgentPanel'
import { MobileApp } from './ui/mobile/MobileApp'
import { scriptFromHash } from './core/commands/script'
import { hasClipboard } from './core/commands/impl/clipboard'
import { CLOUD_ENABLED } from './core/io/backend'
import { BRAND_HTML } from './ui/brand'
import { focusCommandLine } from './ui/focus'
import { StatusBar } from './ui/StatusBar'
import { CommandLine } from './ui/CommandLine'
import { CommandBar } from './ui/CommandBar'
import { PropertiesPalette } from './ui/PropertiesPalette'
import { LayerDialog } from './ui/LayerDialog'
import { HelpDialog } from './ui/HelpDialog'
import { LoginDialog } from './ui/LoginDialog'
import { OpenDialog } from './ui/OpenDialog'
import { OptionsDialog } from './ui/OptionsDialog'
import { OsnapDialog } from './ui/OsnapDialog'
import { DimStyleDialog } from './ui/DimStyleDialog'
import { DwgPropsDialog } from './ui/DwgPropsDialog'
import { SolidConvertBar, SolidImportDialog } from './ui/SolidImportDialog'
import { VersionAskBar } from './ui/VersionAskBar'
import { XrefDialog } from './ui/XrefDialog'
import { XattachDialog } from './ui/XattachDialog'
import { XrefManager, XrefNoticeBar } from './ui/XrefManager'
import { AttEditDialog } from './ui/AttEditDialog'
import { PageSetupDialog } from './ui/PageSetupDialog'
import { SaveAsDialog } from './ui/SaveAsDialog'
import { TemplateDialog } from './ui/TemplateDialog'
import { WelcomeDialog } from './ui/WelcomeDialog'
import { shouldShowWelcome, welcomeSeen } from './ui/welcome'
import { LinetypeDialog } from './ui/LinetypeDialog'
import { HatchPanel } from './ui/HatchPanel'
import { RealtimeMenu } from './ui/RealtimeMenu'
import { useStore } from './store/store'
import { canAutosave } from './core/io/autosave'
import { sysvars } from './core/commands/sysvars'
import { docsUrl } from './core/about'
import { backButtonPos } from './core/ui/phone'
import { UiIcon } from './ui/uiIcons'
import { Tooltip } from './ui/Tooltip'

/**
 * ¿Se está editando texto ahora mismo? El foco de Cota vive en la línea de comandos, así que si se
 * exigiera "ningún campo enfocado" los atajos del modelo (Ctrl+Z/Ctrl+Y) nunca dispararían. Sólo la
 * línea de comandos **con texto a medio tipear** y cualquier otro campo cuentan como edición de texto.
 */
function editingText(): boolean {
  const el = document.activeElement as HTMLInputElement | null
  if (!el || (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA')) return false
  if (el.getAttribute('data-testid') === 'command-input') return el.value !== ''
  return true
}

/** ¿El foco está en un campo de texto o un combo que no es la línea de comandos? Ahí se escribe normal. */
function inOtherField(): boolean {
  const el = document.activeElement as HTMLElement | null
  if (!el || el.getAttribute('data-testid') === 'command-input') return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

export default function App() {
  const openHelp = useStore((s) => s.openHelp)
  const mobile = useStore((s) => s.viewForce ?? mobileActive(s.viewMode))
  const toggleOrtho = useStore((s) => s.toggleOrtho)
  const toggleSnap = useStore((s) => s.toggleSnap)
  const toggleEsnap = useStore((s) => s.toggleEsnap)
  const toggleOtrack = useStore((s) => s.toggleOtrack)
  const toggleDynInput = useStore((s) => s.toggleDynInput)
  const togglePolar = useStore((s) => s.togglePolar)
  const email = useStore((s) => s.email)
  const hideAccount = useStore((s) => s.hideAccount)
  const token = useStore((s) => s.token)
  const docName = useStore((s) => s.docName)
  const docFolder = useStore((s) => s.docFolder)
  const docId = useStore((s) => s.docId)
  const setDocPath = useStore((s) => s.setDocPath)
  const openLoginDialog = useStore((s) => s.openLoginDialog)
  const logout = useStore((s) => s.logout)
  const restoreSession = useStore((s) => s.restoreSession)
  const palette = useStore((s) => s.propsPalette)
  const toggleProperties = useStore((s) => s.toggleProperties)
  const autosave = useStore((s) => s.autosave)
  const fsFolderName = useStore((s) => s.fsFolderName)
  const fsFilePath = useStore((s) => s.fsFilePath)
  const fsPending = useStore((s) => s.fsPending)
  const fsSupported = useStore((s) => s.fsSupported)
  const pickWorkspaceFolder = useStore((s) => s.pickWorkspaceFolder)
  const reconnectWorkspace = useStore((s) => s.reconnectWorkspace)
  const toggleAutosave = useStore((s) => s.toggleAutosave)
  const lastSavedRev = useRef(-1)
  const cleanScreen = useStore((s) => s.cleanScreen)

  // Restaura sólo el estado de UI; el JWT real nunca es accesible desde JavaScript.
  useEffect(() => {
    void restoreSession()
  }, [restoreSession])

  // Archivos soltados sobre Cota: un plano se abre (con las imágenes que vengan con él); imágenes solas se le cargan
  // al dibujo abierto. Sin esto el navegador abriría el archivo en la pestaña y se perdería el dibujo.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files')
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      void useStore.getState().openDeviceFiles([...(e.dataTransfer?.files ?? [])])
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])

  // Bienvenida del primer minuto: se decide con la URL de entrada (antes de que un `#script=` se borre) y con
  // el dibujo inicial, que puede haberlo abierto un enlace, la carpeta de trabajo o la nube.
  useEffect(() => {
    const { search, hash } = window.location
    const t = window.setTimeout(() => {
      const show = shouldShowWelcome({
        search,
        hash,
        webdriver: navigator.webdriver === true,
        phone: isPhone() || useStore.getState().viewMode === 'mobile',
        seen: welcomeSeen(),
        hasContent: useStore.getState().doc.entities.length > 0,
      })
      if (show) useStore.getState().openWelcome()
    }, 300)
    return () => window.clearTimeout(t)
  }, [])

  // Un enlace compartido (`#script=…`) abre el lote en el diálogo SCRIPT: se revisa y sólo corre si se confirma.
  useEffect(() => {
    const t = scriptFromHash(window.location.hash)
    if (t === null) return
    useStore.getState().openScript(t, true)
    history.replaceState(null, '', window.location.pathname + window.location.search)
  }, [])

  // Cerrar o recargar la pestaña con cambios sin guardar pide confirmación al navegador (el dibujo que se
  // muestra al arrancar cuenta como guardado).
  useEffect(() => {
    useStore.getState().markSaved()
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!useStore.getState().isDirty()) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  // Imprimir desde el menú del navegador: la hoja de la pestaña actual, no la interfaz.
  useEffect(() => watchBrowserPrint(() => useStore.getState().printPage()), [])

  // Autoguardado cada 2 min, si el documento cambió desde el último guardado. Guarda en la cuenta
  // (si hay sesión) o sobre el archivo abierto de la carpeta local; un dibujo local que
  // todavía no se guardó nunca no se crea solo: hace falta un SAVE explícito.
  useEffect(() => {
    if (!autosave) return
    const id = setInterval(() => {
      const s = useStore.getState()
      // Sin cambios sin guardar no hay nada que guardar (la vista previa del agente cambia la revisión, no el dibujo).
      // Durante la vista previa de una animación se espera: las piezas no están en su lugar.
      if (!canAutosave(s) || !s.isDirty() || s.anim.previewing) return
      const rev = s.doc.revision
      if (rev === lastSavedRev.current) return
      lastSavedRev.current = rev
      void s.saveDocument({ auto: true }) // sin versión ni pregunta
    }, 120_000)
    return () => clearInterval(id)
  }, [autosave])

  // SAVETIME (CAD clásico): cada N minutos con cambios, una copia de recuperación `.sv$` junto al dibujo en la carpeta
  // local (no pisa el dibujo ni cuenta como guardado). Se mira cada 30 s para seguir el valor de SAVETIME.
  useEffect(() => {
    let since = performance.now()
    let rev = useStore.getState().doc.revision
    const id = setInterval(() => {
      const s = useStore.getState()
      if (!sysvars.SAVETIME || s.doc.revision === rev || !s.isDirty() || s.anim.previewing || performance.now() - since < sysvars.SAVETIME * 60_000) return
      since = performance.now()
      rev = s.doc.revision
      void s.writeRecovery()
    }, 30_000)
    return () => clearInterval(id)
  }, [])

  // App instalable: el botón aparece cuando el navegador ofrece instalarla.
  const [installable, setInstallable] = useState(canInstall())
  useEffect(() => onInstallChange(() => setInstallable(canInstall())), [])

  // Pantalla completa recordada: los navegadores sólo la permiten tras un gesto, así que se reactiva
  // con el primer clic o tecla; si el usuario sale (mantener Esc, F11 del navegador), queda anotado.
  useEffect(() => {
    const st = useStore.getState
    const onChange = () => {
      if (!document.fullscreenElement && st().fullscreen) st().setFullscreen(false, false)
    }
    const onGesture = () => {
      if (st().fullscreen && !document.fullscreenElement) void enterFullscreen()
    }
    document.addEventListener('fullscreenchange', onChange)
    window.addEventListener('pointerdown', onGesture, true)
    window.addEventListener('keydown', onGesture, true)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      window.removeEventListener('pointerdown', onGesture, true)
      window.removeEventListener('keydown', onGesture, true)
    }
  }, [])

  // El foco no se queda en la nada: si cae en el body (un menú o un panel que se cierra, un botón que desaparece),
  // vuelve a la línea de comandos, salvo que haya un cuadro de diálogo abierto o texto marcado para copiar.
  useEffect(() => {
    let down = false
    const settle = () => {
      if (down || document.activeElement !== document.body || document.querySelector('.modal-backdrop')) return
      if (!document.getSelection()?.isCollapsed) return
      focusCommandLine()
    }
    const onFocusOut = () => setTimeout(settle, 0)
    const onDown = () => (down = true)
    const onUp = (e: PointerEvent) => {
      down = false
      if (e.pointerType !== 'touch') setTimeout(settle, 0) // en un teléfono no se abre el teclado con cada toque
    }
    document.addEventListener('focusout', onFocusOut)
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointerup', onUp, true)
    return () => {
      document.removeEventListener('focusout', onFocusOut)
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('pointerup', onUp, true)
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Como el CAD clásico: escribir con el cursor en cualquier lado va a la línea de comandos, salvo que se esté
      // escribiendo en otro campo de texto o haya un cuadro de diálogo abierto. El foco cambia antes
      // de que llegue la tecla.
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !inOtherField() && !document.querySelector('.modal-backdrop')) {
        const el = document.activeElement as HTMLElement | null
        const onButton = !!el && (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button')
        if (!(e.key === ' ' && onButton)) focusCommandLine()
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === '0' || e.key === '9')) {
        // Ctrl+0 = pantalla limpia, Ctrl+9 = línea de comandos compacta (el CAD clásico).
        e.preventDefault()
        const s = useStore.getState()
        if (e.key === '0') s.setScreen({ cleanScreen: !s.cleanScreen })
        else s.setScreen({ commandLineCompact: !s.commandLineCompact })
        return
      }
      // Portapapeles del dibujo (CAD clásico): Ctrl+C, Ctrl+X, Ctrl+Shift+C y Ctrl+V. Si hay texto marcado (en la
      // línea de comandos o en la página), el atajo queda para el texto.
      const k = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === 'c' || k === 'x' || k === 'v') && !editingText() && !inOtherField()) {
        const el = document.activeElement as HTMLInputElement | null
        const textMarked = !!window.getSelection()?.toString() || (!!el && typeof el.selectionStart === 'number' && el.selectionStart !== el.selectionEnd)
        const s = useStore.getState()
        if (!textMarked && !s.engine.busy) {
          const cmd = k === 'v' ? 'PASTECLIP' : k === 'x' ? 'CUTCLIP' : e.shiftKey ? 'COPYBASE' : 'COPYCLIP'
          // Sin objetos copiados, Ctrl+V queda para el texto: un lote pegado en la línea de comandos corre entero.
          if ((k === 'v' && hasClipboard()) || (k !== 'v' && (s.selection.length || cmd === 'COPYBASE'))) {
            e.preventDefault()
            s.submitCommand(cmd)
            return
          }
        }
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A') && e.shiftKey && !e.altKey && !editingText() && !inOtherField()) {
        // Ctrl+Shift+A = selección de grupos sí/no (PICKSTYLE), como el CAD clásico.
        e.preventDefault()
        useStore.getState().togglePickstyle()
        return
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A') && !e.shiftKey && !e.altKey) {
        // Ctrl+A = seleccionar todo (CAD clásico), salvo que se esté escribiendo en un campo.
        if (!editingText() && !inOtherField()) {
          e.preventDefault()
          useStore.getState().selectAll()
        }
        return
      }
      if (e.key === 'F7') {
        // F7 = mostrar u ocultar la grilla.
        e.preventDefault()
        useStore.getState().setGrid()
      } else if (e.key === 'F8') {
        e.preventDefault()
        toggleOrtho()
      } else if (e.key === 'F9') {
        e.preventDefault()
        toggleSnap()
      } else if (e.key === 'F3') {
        e.preventDefault()
        toggleEsnap()
      } else if (e.key === 'F11') {
        // F11 = object snap tracking (CAD clásico); se evita el pantalla completa del navegador.
        e.preventDefault()
        toggleOtrack()
      } else if (e.key === 'F10' && !e.shiftKey) {
        // F10 = rastreo polar (CAD clásico); Shift+F10 sigue siendo el menú contextual.
        e.preventDefault()
        togglePolar()
      } else if (e.key === 'F1') {
        // F1 = ayuda: la sección del comando en curso en la referencia, o el inicio de la documentación.
        e.preventDefault()
        const name = useStore.getState().engine.activeName
        window.open(docsUrl(name ? `commands/#${name.toLowerCase()}` : ''), '_blank', 'noopener')
      } else if (e.key === 'F12') {
        // F12 = entrada dinámica (CAD clásico): coordenadas relativas sin '@' tras el primer punto.
        e.preventDefault()
        toggleDynInput()
      } else if (e.key === 'Delete') {
        // Suprimir: borra la selección cuando no hay comando activo ni se está tecleando.
        const s = useStore.getState()
        const el = document.activeElement as HTMLInputElement | null
        const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.value !== ''
        if (!typing && s.prompt === '' && s.selection.length > 0) {
          e.preventDefault()
          s.deleteSelection()
        }
      } else if (e.key === 'Escape') {
        // Esc cierra el cuadro de diálogo de arriba, como su ✕.
        const dialogs = document.querySelectorAll('.modal-backdrop')
        const top = dialogs[dialogs.length - 1]
        if (top) {
          e.preventDefault()
          top.querySelector<HTMLElement>('[aria-label="Close"]')?.click()
          return
        }
        // ESC global: si el foco no está en la línea de comandos (que ya la maneja), cancela y
        // deselecciona igual (permite deseleccionar con el cursor sobre el viewport).
        const el = document.activeElement as HTMLElement | null
        const inCmd = el?.getAttribute('data-testid') === 'command-input'
        if (!inCmd) useStore.getState().cancel()
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
        // Ctrl+Z = undo del modelo (salvo que se esté editando texto en un campo).
        if (!editingText()) {
          e.preventDefault()
          useStore.getState().undo()
        }
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key === 'y' || e.key === 'Y' || ((e.key === 'z' || e.key === 'Z') && e.shiftKey))
      ) {
        // Ctrl+Y (o Ctrl+Shift+Z) = redo.
        if (!editingText()) {
          e.preventDefault()
          useStore.getState().redo()
        }
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        // Ctrl+S guarda sin preguntar; Ctrl+Shift+S pide el nombre (guardar como). Nunca "guardar página" del navegador.
        e.preventDefault()
        const s = useStore.getState()
        if (e.shiftKey || !s.hasSaveTarget()) s.openSaveAs()
        else void s.saveDocument()
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'p' || e.key === 'P')) {
        // Ctrl+P abre PLOT: el navegador imprimiría su ventana. Con otro diálogo abierto no hace nada.
        e.preventDefault()
        if (!document.querySelector('.modal-backdrop')) useStore.getState().runMacro(['PLOT'])
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'r' || e.key === 'R') && !e.shiftKey) {
        // Ctrl+R = siguiente viewport (CAD clásico); se evita la recarga del navegador.
        e.preventDefault()
        useStore.getState().cycleViewport()
      } else if (e.ctrlKey && (e.key === 'PageUp' || e.key === 'PageDown')) {
        // Ctrl+PgUp/PgDn = pestaña anterior/siguiente (Model, Layout1, …), como el CAD clásico.
        e.preventDefault()
        useStore.getState().cycleTab(e.key === 'PageUp' ? -1 : 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [toggleOrtho, toggleSnap, toggleEsnap, toggleOtrack, toggleDynInput, togglePolar])
  /** Tamaño de los botones de las barras (Options ▸ Display): fija `--tb-btn` y `--tb-icon` en el CSS. */
  const toolIconSize = useStore((s) => s.toolIconSize)

  // Vista para el celular en obra: reemplaza el editor completo.
  if (mobile)
    return (
      <>
        <MobileApp />
        <RenderView />
      </>
    )
  const phone = isPhone()

  return (
    <>
    {/* En un celular con la vista completa abierta: un toque vuelve a la vista para el celular (encima de todo). */}
    {phone && createPortal(<BackToMobile />, document.body)}
    {/* En un celular la vista completa se ajusta al ancho de la pantalla (barras en dos filas, paneles encima). */}
    <div className={phone ? 'app app-phone' : 'app'} data-tb-size={toolIconSize}>
      <header className="topbar">
        <button
          className="icon-btn"
          title="Show/hide the Properties palette (PROPERTIES)"
          onClick={toggleProperties}
          data-testid="toggle-sidebar"
        >
          <UiIcon name="panel-left" />
        </button>
        <span className="brand" title="Cota — free CAD in your browser" aria-label="Cota" dangerouslySetInnerHTML={{ __html: BRAND_HTML }} />
        <input
          className="doc-name-input"
          value={docFolder ? `${docFolder}/${docName}` : docName}
          onChange={(e) => setDocPath(e.target.value)}
          title="Drawing name / project folder (editable). Use folder/subfolder/name"
          aria-label="Drawing name and folder"
          spellCheck={false}
          autoComplete="off"
          data-testid="doc-name"
        />
        {/* El dibujo está "guardado" si tiene documento en la nube o archivo en la carpeta local. */}
        <span className="muted doc-dirty" title={docId || fsFilePath ? 'Saved' : 'Unsaved'}>{docId || fsFilePath ? '' : '*'}</span>
        {/* Carpeta de trabajo del sistema: SAVE/OPEN usan archivos reales de esa carpeta. */}
        <button
          className={'btn workspace-btn' + (fsFolderName && !fsPending ? ' on' : '')}
          data-testid="workspace-button"
          title={
            fsPending
              ? `Reconnect "${fsFolderName}" (the browser needs your confirmation again)`
              : fsFolderName
                ? `Working folder: ${fsFolderName}${fsFilePath ? ` — ${fsFilePath}` : ''} (click to change)`
                : fsSupported
                  ? 'Choose a system folder for your drawings (OPENFOLDER)'
                  : 'This browser cannot open system folders (Chrome/Edge required): drawings are stored in your account'
          }
          onClick={() => void (fsPending ? reconnectWorkspace() : pickWorkspaceFolder())}
        >
          <UiIcon name={fsFolderName || !CLOUD_ENABLED ? 'folder' : 'cloud'} size={14} />
          <span className="workspace-label">{fsPending ? `${fsFolderName} · Reconnect` : fsFolderName ? fsFolderName : CLOUD_ENABLED ? 'Cloud' : 'Choose folder'}</span>
        </button>
        <span className="topbar-sep" aria-hidden="true" />
        {/* Barra única: los menús van en la misma línea que la barra superior. */}
        <CommandBar />
        <div className="spacer" />
        <button className="btn ghost render-btn" aria-label="Render" onClick={() => useRender.getState().show()} title="Render: photorealistic image of the model (RENDER)" data-testid="render-button">
          <UiIcon name="render" size={14} /> <span className="render-label">Render</span>
        </button>
        {installable && !isStandalone() && (
          <button className="btn ghost" onClick={() => void promptInstall()} title="Install Cota as an app: its own window, without the address bar, with a desktop shortcut; works offline" data-testid="install-app">
            Install app
          </button>
        )}
        <button
          className={'btn ghost autosave-btn' + (autosave ? ' on' : '')}
          onClick={toggleAutosave}
          title="Toggle autosave (every 2 min)"
          data-testid="autosave-toggle"
          aria-pressed={autosave}
          aria-label={`Autosave ${autosave ? 'on' : 'off'}`}
        >
          <span className="autosave-label">Autosave {autosave ? 'on' : 'off'}</span>
        </button>
        <button className="btn ghost" onClick={openHelp} data-testid="help-button">
          Help
        </button>
        {token ? (
          <>
            <span className="user-email" data-testid="user-email">
              {hideAccount ? 'Signed in' : email}
            </span>
            <button className="btn ghost" onClick={logout} data-testid="logout-button">
              Logout
            </button>
          </>
        ) : (
          CLOUD_ENABLED && <button className="btn primary" onClick={openLoginDialog} data-testid="login-button">
            Login
          </button>
        )}
      </header>

      <div className="main">
        {/* La paleta acoplada a la izquierda va antes del área de dibujo; flotante se posiciona sola. */}
        {/* Pantalla limpia (Ctrl+0): sin paletas ni barras de herramientas. */}
        {!cleanScreen && palette.open && palette.dock !== 'right' && <PropertiesPalette />}
        {/* Barras acopladas a los cuatro bordes del dibujo; la pantalla limpia (Ctrl+0) las oculta. */}
        <section className="center">
          {!cleanScreen && <ToolbarDock side="top" />}
          {!cleanScreen && <ToolbarDock side="left" />}
          <ViewportView />
          {!cleanScreen && <ToolbarDock side="right" />}
          {!cleanScreen && <ToolbarDock side="bottom" />}
          <StatusBar />
        </section>
        {!cleanScreen && palette.open && palette.dock === 'right' && <PropertiesPalette />}
        {!cleanScreen && <MaterialsPanel />}
        {!cleanScreen && <PartsPanel />}
        {!cleanScreen && <AgentPanel />}
      </div>

      {!cleanScreen && <FloatingToolbars />}
      <ToolbarDialog />
      <CommandLine />
      <HelpDialog />
      <LoginDialog />
      <OpenDialog />
      <OptionsDialog />
      <OsnapDialog />
      <DimStyleDialog />
      <DimContextMenu />
      <ContextMenu />
      <DwgPropsDialog />
      <XrefDialog />
      <XattachDialog />
      <XrefManager />
      <XrefNoticeBar />
      <SolidImportDialog />
      <SolidConvertBar />
      <VersionAskBar />
      <AttEditDialog />
      <PageSetupDialog />
      <TemplateDialog />
      <SaveAsDialog />
      <WelcomeDialog />
      <LayerDialog />
      <LinetypeDialog />
      <HatchPanel />
      <RealtimeMenu />
      <FlatshotDialog />
      <SolidHistoryPanel />
      <PlotDialog />
      <QSelectDialog />
      <AssemblyDialog />
      <AnimationPanel />
      <RenderView />
      <ScriptDialog />
      <ViewGenDialog />
      <GeometricToleranceDialog />
      <AnnotationSymbolDialog />
      <Tooltip />
    </div>
    </>
  )
}

/**
 * Botón para volver a la vista del celular desde la vista completa: abajo al centro del dibujo. Si el navegador quedó
 * con zoom o corrido (el «visual viewport»), lo sigue para estar siempre a la vista y del mismo tamaño.
 */
function BackToMobile() {
  const ref = useRef<HTMLButtonElement>(null)
  const [pos, setPos] = useState({ left: 10, top: 10, scale: 1 })
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    let watched: Element | null = null
    const ro = new ResizeObserver(() => update())
    function update() {
      const draw = document.querySelector('.app .center > .viewport')
      // El dibujo cambia de elemento al pasar del modelo a un layout: se observa el actual.
      if (draw !== watched) {
        if (watched) ro.unobserve(watched)
        if (draw) ro.observe(draw)
        watched = draw
      }
      const el = ref.current
      const size = { w: el?.offsetWidth ?? 140, h: el?.offsetHeight ?? 40 }
      const next = backButtonPos(draw?.getBoundingClientRect() ?? null, vv!, size)
      setPos((p) => (p.left === next.left && p.top === next.top && p.scale === next.scale ? p : next))
    }
    update()
    const center = document.querySelector('.app .center')
    if (center) ro.observe(center)
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    return () => {
      ro.disconnect()
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [])
  return (
    <button
      ref={ref}
      className="back-to-mobile"
      data-testid="back-to-mobile"
      title="Back to the phone view"
      style={{ left: pos.left, top: pos.top, transform: `scale(${pos.scale})` }}
      onClick={() => useStore.getState().setScreen({ mobileView: true })}
    >
      <UiIcon name="phone" />
      Mobile view
    </button>
  )
}
