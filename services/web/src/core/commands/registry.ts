import type { CommandEngine } from './CommandEngine'
import type { Command } from './types'
import { lineCommand, rayCommand, xlineCommand } from './impl/line'
import { circleCommand } from './impl/circle'
import { arcCommand } from './impl/arc'
import { ellipseCommand } from './impl/ellipse'
import { mtextCommand, textCommand } from './impl/text'
import { plineCommand } from './impl/pline'
import { rectangleCommand } from './impl/rectangle'
import { splineCommand } from './impl/spline'
import {
  copyCommand,
  eraseCommand,
  moveCommand,
  redoCommand,
  scaleCommand,
  selectCommand,
  selectAllCommand,
  undoCommand,
} from './impl/editing'
import { rotateCommand } from './impl/rotate'
import { mirrorCommand } from './impl/mirror'
import { stretchCommand } from './impl/stretch'
import { aboutCommand, docsCommand, makeHelpCommand, welcomeCommand } from './impl/help'
import { cloudCommand, loginCommand, newCommand, openCmdlineCommand, openCommand, openFolderCommand, openRecentCommand, saveCommand, versioningCommand, versionsCommand } from './impl/file'
import { planCommand, ucsCommand, ucsiconCommand, ucsVarCommands } from './impl/ucs'
import { extrudeCommand } from './impl/extrude'
import { boxCommand, coneCommand, cylinderCommand, sphereCommand, torusCommand } from './impl/primitives'
import { polygonCommand } from './impl/polygon'
import { cannoscaleCommand, dimStyleCmdlineCommand, dimStyleCommand, dimVarCommands } from './impl/dimstyle'
import { dimSymbolCommand } from './impl/dimsymbol'
import { dimAssocCommand, dimDisassociateCommand, dimReassociateCommand, dimRegenCommand } from './impl/dimassoc'
import { dimBreakCommand, dimEditCommand, dimInspectCommand, dimJoglineCommand, dimOverrideCommand, dimSpaceCommand, dimTeditCommand } from './impl/dimedit'
import { matchPropCommand } from './impl/matchprop'
import { layerToolCommands } from './impl/layertools'
import { dashLinetypeCommand, linetypeCommand, linetypeVarCommands } from './impl/linetype'
import { peditCommand, peditVarCommands } from './impl/pedit'
import { dashHatchCommand, dashHatchEditCommand, hatchCommand, hatchEditCommand, hatchVarCommands } from './impl/hatch'
import { boundaryCommand } from './impl/boundary'
import { regionCommand } from './impl/region'
import { centerlineCommand, mleaderAlignCommand, mleaderCommand, mleaderEditCommand, mleaderStyleCommand, qleaderCommand } from './impl/mleader'
import { datumCommand, toleranceCliCommand, toleranceCommand } from './impl/tolerance'
import { edgeSymbolCliCommand, edgeSymbolCommand, surfTextureCliCommand, surfTextureCommand, weldSymbolCliCommand, weldSymbolCommand } from './impl/annosymbols'
import { revolveCommand } from './impl/revolve'
import { intersectCommand, subtractCommand, unionCommand } from './impl/csg'
import { orthographicCommand, perspectiveCommand, viewCommand } from './impl/view'
import { dashPanCommand, limitsCommand, navCommands, panCommand, zoomCommand, zoomVarCommands } from './impl/zoom'
import { saveVarCommands } from './impl/savevars'
import { divideCommand, measureCommand, pointCommand, pointVarCommands } from './impl/points'
import { arrayCommand } from './impl/array'
import { blockCommand, explodeCommand, insertCommand } from './impl/block'
import { blockEditorCommands } from './impl/bedit'
import { tracebackCommand } from './impl/traceback'
import { noteCommand } from './impl/note'
import { flatshotCommand } from './impl/project'
import { drawingViewCommands } from './impl/viewbase'
import { solprofCommand } from './impl/solprof'
import { autodimCommand } from './impl/autodim'
import { extendCommand, trimCommand } from './impl/trim'
import { offsetCommand, offsetGapTypeCommand } from './impl/offset'
import { joinCommand } from './impl/join'
import { breakAtPointCommand, breakCommand } from './impl/break'
import { lengthenCommand } from './impl/lengthen'
import { chamferCommand, filletCommand } from './impl/fillet'
import { chamferEdgeCommand, filletEdgeCommand } from './impl/filletEdge'
import { alignCommand } from './impl/align'
import { vportsCommand } from './impl/vports'
import { plotCommand, plotNowCommand, publishCommand } from './impl/plot'
import { layoutCommand, pagesetupCommand } from './impl/layout'
import { mviewCommand } from './impl/mview'
import { mspaceCommand, pspaceCommand, vpmaxCommand, vpminCommand } from './impl/mspace'
import { vpclipCommand } from './impl/vpclip'
import { vplayerCommand } from './impl/vplayer'
import { dwgpropsCommand, fieldCommand, updatefieldCommand } from './impl/field'
import { attdefCommand, attdispCommand, atteditCommand, attsyncCommand, eatteditCommand } from './impl/attribs'
import { distCommand } from './impl/dist'
import { groupCliCommand, groupCommand, hideObjectsCommand, isolateObjectsCommand, pickstyleCommand, qselectCommand, ungroupCommand, unisolateObjectsCommand } from './impl/group'
import { assemblyCommand, bcountCommand } from './impl/assembly'
import { jointCommand } from './impl/joint'
import { xattachCommand, xattachPromptCommand, xrefCommand, xrefPromptCommand } from './impl/xref'
import { animateCommand, dashAnimateCommand } from './impl/animate'
import { partsCommand, partsPlaceCommand } from './impl/parts'
import { matassignCommand, materialsCommand, renderCommand } from './impl/render'
import { purgeCommand } from './impl/purge'
import { threadCommand } from './impl/thread'
import { scriptCommand } from './impl/script'
import { agentCommand, compactCommand } from './impl/agent'
import { colorCommand, lwdisplayCommand, lweightCommand } from './impl/objectprops'
import { draworderCommand, texttofrontCommand } from './impl/draworder'
import { areaCommand, idCommand, listCommand, masspropCommand, polarAngCommand } from './impl/inquiry'
import { exportCommand, importCommand } from './impl/io'
import { imageCmdlineCommand, imageCommand } from './impl/image'
import { optionsCommand, themeCommand } from './impl/options'
import { osnapCommand } from './impl/osnap'
import { shademodeCommand, vscurrentCommand } from './impl/vstyle'
import { redrawCommand } from './impl/redraw'
import { dashToolbarCommand, fullscreenCommand, gridCommand, layerCommand, propertiesCommand, toolbarCommand, screenCommands, navvcubeCommand, mobileviewCommand } from './impl/ui'
import { promptCommand } from './impl/ai'
import { agentboxCommand } from './impl/agentbox'
import { solidparamCommand } from './impl/solidparam'
import { editFeatureCommand, endFeatureCommand } from './impl/editfeature'
import { solidhistoryCliCommand, solidhistoryCommand } from './impl/solidhistory'
import { clipboardCommands } from './impl/clipboard'
import { sliceCommand } from './impl/slice'
import { templateCommand, unitsCommand } from './impl/units'
import {
  dimAlignedCommand,
  dimAngularCommand,
  dimArcCommand,
  dimBaselineCommand,
  dimCenterCommand,
  dimCommand,
  dimContinueCommand,
  dimDiameterCommand,
  dimJoggedCommand,
  dimLinearCommand,
  dimOrdinateCommand,
  dimRadiusCommand,
  dimTextSizeCommand,
  leaderCommand,
  qdimCommand,
} from './impl/dim'

/** Registra los comandos disponibles (+ persistencia + edición ). */
/**
 * Comandos que sólo leen o fijan una variable de sistema (DIMCLRD, HPNAME, ZOOMFACTOR…): se escriben en la
 * línea de comandos pero no van en los menús, como en el CAD clásico.
 */
export const VARIABLE_COMMANDS = new Set<string>(['OFFSETGAPTYPE', 'DIMTEXTSIZE', 'DIMASSOC', 'CANNOSCALE'])

function registerVariable(engine: CommandEngine, c: Command): void {
  VARIABLE_COMMANDS.add(c.name)
  engine.register(c)
}

export function registerDefaultCommands(engine: CommandEngine): void {
  // Dibujo 2D
  engine.register(lineCommand)
  engine.register(xlineCommand)
  engine.register(rayCommand)
  engine.register(circleCommand)
  engine.register(polygonCommand)
  engine.register(arcCommand)
  engine.register(ellipseCommand)
  engine.register(textCommand)
  engine.register(mtextCommand)
  engine.register(plineCommand)
  engine.register(rectangleCommand)
  engine.register(splineCommand)
  // Edición
  engine.register(selectCommand)
  engine.register(selectAllCommand)
  engine.register(eraseCommand)
  engine.register(moveCommand)
  engine.register(copyCommand)
  for (const c of clipboardCommands) engine.register(c)
  engine.register(sliceCommand)
  engine.register(unitsCommand)
  engine.register(templateCommand)
  engine.register(scaleCommand)
  engine.register(rotateCommand)
  engine.register(mirrorCommand)
  engine.register(stretchCommand)
  engine.register(trimCommand)
  engine.register(extendCommand)
  engine.register(offsetCommand)
  engine.register(offsetGapTypeCommand)
  engine.register(joinCommand)
  engine.register(breakCommand)
  engine.register(breakAtPointCommand)
  engine.register(lengthenCommand)
  engine.register(alignCommand)
  engine.register(filletCommand)
  engine.register(chamferCommand)
  engine.register(filletEdgeCommand)
  engine.register(solidparamCommand)
  // Historial paramétrico de sólidos.
  for (const c of [solidhistoryCommand, solidhistoryCliCommand, editFeatureCommand, endFeatureCommand]) engine.register(c)
  engine.register(chamferEdgeCommand)
  engine.register(undoCommand)
  engine.register(redoCommand)
  engine.register(arrayCommand)
  engine.register(distCommand)
  for (const c of [idCommand, areaCommand, listCommand, masspropCommand]) engine.register(c)
  registerVariable(engine, polarAngCommand)
  for (const c of [groupCommand, ungroupCommand, groupCliCommand, qselectCommand, isolateObjectsCommand, hideObjectsCommand, unisolateObjectsCommand]) engine.register(c)
  // Ensambles.
  for (const c of [assemblyCommand, bcountCommand, jointCommand]) engine.register(c)
  // Referencias externas (piezas vinculadas).
  for (const c of [xattachCommand, xattachPromptCommand, xrefCommand, xrefPromptCommand]) engine.register(c)
  // Animaciones y video.
  for (const c of [animateCommand, dashAnimateCommand]) engine.register(c)
  for (const c of [renderCommand, materialsCommand, matassignCommand, partsCommand, partsPlaceCommand]) engine.register(c)
  registerVariable(engine, pickstyleCommand)
  engine.register(purgeCommand)
  engine.register(threadCommand)
  engine.register(scriptCommand)
  engine.register(agentCommand)
  engine.register(compactCommand)
  engine.register(agentboxCommand)
  engine.register(colorCommand)
  engine.register(lweightCommand)
  registerVariable(engine, lwdisplayCommand)
  engine.register(draworderCommand)
  engine.register(texttofrontCommand)
  engine.register(blockCommand)
  engine.register(insertCommand)
  for (const c of blockEditorCommands) engine.register(c)
  engine.register(tracebackCommand)
  engine.register(noteCommand)
  engine.register(explodeCommand)
  engine.register(flatshotCommand)
  for (const c of drawingViewCommands) engine.register(c)
  engine.register(solprofCommand)
  engine.register(autodimCommand)
  // 3D
  engine.register(extrudeCommand)
  engine.register(revolveCommand)
  engine.register(boxCommand)
  engine.register(cylinderCommand)
  engine.register(coneCommand)
  engine.register(sphereCommand)
  engine.register(torusCommand)
  engine.register(unionCommand)
  engine.register(subtractCommand)
  engine.register(intersectCommand)
  engine.register(viewCommand)
  engine.register(perspectiveCommand)
  engine.register(orthographicCommand)
  engine.register(zoomCommand)
  engine.register(panCommand)
  for (const c of navCommands) engine.register(c)
  engine.register(dashPanCommand)
  engine.register(limitsCommand)
  for (const c of zoomVarCommands) registerVariable(engine, c)
  for (const c of saveVarCommands) registerVariable(engine, c)
  engine.register(pointCommand)
  engine.register(divideCommand)
  engine.register(measureCommand)
  for (const c of pointVarCommands) registerVariable(engine, c)
  engine.register(vportsCommand)
  engine.register(vscurrentCommand)
  engine.register(shademodeCommand)
  engine.register(redrawCommand)
  engine.register(propertiesCommand)
  engine.register(layerCommand)
  engine.register(toolbarCommand)
  engine.register(dashToolbarCommand)
  engine.register(gridCommand)
  engine.register(fullscreenCommand)
  for (const c of screenCommands) engine.register(c)
  engine.register(navvcubeCommand)
  engine.register(mobileviewCommand)
  engine.register(promptCommand)
  engine.register(plotCommand)
  engine.register(plotNowCommand)
  engine.register(publishCommand)
  engine.register(layoutCommand)
  engine.register(pagesetupCommand)
  engine.register(mviewCommand)
  engine.register(mspaceCommand)
  engine.register(pspaceCommand)
  engine.register(vpmaxCommand)
  engine.register(vpminCommand)
  engine.register(vpclipCommand)
  engine.register(vplayerCommand)
  engine.register(fieldCommand)
  engine.register(updatefieldCommand)
  engine.register(dwgpropsCommand)
  engine.register(attdefCommand)
  engine.register(atteditCommand)
  engine.register(eatteditCommand)
  engine.register(attsyncCommand)
  engine.register(attdispCommand)

  engine.register(dimCommand)
  engine.register(qdimCommand)
  engine.register(dimLinearCommand)
  engine.register(dimAlignedCommand)
  engine.register(dimAngularCommand)
  engine.register(dimRadiusCommand)
  engine.register(dimDiameterCommand)
  engine.register(dimJoggedCommand)
  engine.register(dimArcCommand)
  engine.register(dimOrdinateCommand)
  engine.register(dimBaselineCommand)
  engine.register(dimContinueCommand)
  engine.register(leaderCommand)
  engine.register(dimCenterCommand)
  engine.register(dimTextSizeCommand)
  engine.register(dimStyleCommand)
  for (const c of [dimAssocCommand, dimDisassociateCommand, dimReassociateCommand, dimRegenCommand]) engine.register(c)
  for (const c of [dimEditCommand, dimTeditCommand, dimSpaceCommand, dimBreakCommand, dimJoglineCommand, dimInspectCommand, dimOverrideCommand, matchPropCommand]) engine.register(c)
  for (const c of [mleaderCommand, mleaderEditCommand, mleaderAlignCommand, qleaderCommand, mleaderStyleCommand, centerlineCommand]) engine.register(c)
  for (const c of [toleranceCommand, toleranceCliCommand, datumCommand]) engine.register(c)
  for (const c of [surfTextureCommand, surfTextureCliCommand, weldSymbolCommand, weldSymbolCliCommand, edgeSymbolCommand, edgeSymbolCliCommand]) engine.register(c)
  engine.register(dimStyleCmdlineCommand)
  engine.register(cannoscaleCommand)
  engine.register(dimSymbolCommand)
  for (const c of layerToolCommands) engine.register(c)
  for (const c of dimVarCommands) registerVariable(engine, c)
  // Coordenadas
  engine.register(ucsCommand)
  engine.register(planCommand)
  engine.register(ucsiconCommand)
  for (const c of ucsVarCommands) registerVariable(engine, c)
  // Tipos de línea
  engine.register(linetypeCommand)
  engine.register(dashLinetypeCommand)
  for (const c of linetypeVarCommands) registerVariable(engine, c)
  // Sombreados
  engine.register(hatchCommand)
  engine.register(boundaryCommand)
  engine.register(regionCommand)
  engine.register(dashHatchCommand)
  engine.register(hatchEditCommand)
  engine.register(dashHatchEditCommand)
  for (const c of hatchVarCommands) registerVariable(engine, c)
  // PEDIT
  engine.register(peditCommand)
  for (const c of peditVarCommands) registerVariable(engine, c)
  // Archivos / sesión
  engine.register(newCommand)
  engine.register(openCommand)
  engine.register(openCmdlineCommand)
  engine.register(openRecentCommand)
  engine.register(saveCommand)
  engine.register(versionsCommand)
  engine.register(versioningCommand)
  engine.register(loginCommand)
  engine.register(openFolderCommand)
  engine.register(cloudCommand)
  engine.register(importCommand)
  engine.register(exportCommand)
  engine.register(imageCommand)
  engine.register(imageCmdlineCommand)
  engine.register(optionsCommand)
  engine.register(themeCommand)
  engine.register(osnapCommand)
  // Ayuda
  engine.register(makeHelpCommand(() => engine.getCommands()))
  engine.register(aboutCommand)
  engine.register(docsCommand)
  engine.register(welcomeCommand)
}
