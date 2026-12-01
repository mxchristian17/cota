<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/cota-logo-dark.svg">
  <img alt="Cota" src="docs/images/cota-logo-light.svg" width="300">
</picture>

**Dibujalo, modelalo, acotalo.**<br>
**Un CAD 2D + 3D gratuito y de código abierto que funciona en el navegador.**

Dibujo por línea de comandos, sólidos 3D reales y producción completa de planos:
sin instalar, sin cuenta, sin licencia.

[English](README.md) · Español · [Português](README.pt-BR.md)

[**Probalo ahora**](https://mxchristian17.github.io/cota/) ·
[Documentación (en inglés)](https://mxchristian17.github.io/cota/docs/) ·
[**Sponsor**](https://github.com/sponsors/mxchristian17)

[![Un cuadro de bicicleta de ruta en Cota: el modelo 3D con sólidos exactos abiertos desde un STEP y su lámina con vistas lateral y superior, cotas, tabla de tubos, notas y rótulo](docs/images/hero.png)](examples/README.md#road-bike-frame-size-56--exact-solids-from-a-step-and-two-drawing-sheets)

</div>

## Por qué Cota

*Cota* es la medida sobre un plano: el número que convierte un croquis en una pieza que se puede fabricar.

- **Funciona como ya trabaja quien usa CAD.** Escribís `LINE`, `CIRCLE`, `EXTRUDE`, `TRIM`… y seguís los mensajes.
  Coordenadas absolutas, relativas y polares, referencias a objetos, orto, rastreo, pinzamientos y clic derecho como
  Enter. Si usaste un CAD clásico de escritorio, ya sabés usar Cota.
- **2D y 3D en el mismo dibujo.** Perfiles que se extruyen o revolucionan en sólidos, booleanas, empalmes y
  chaflanes de aristas, rotar, simetría y matrices en cualquier vista.
- **Del modelo a la lámina.** Layouts con ventanas a escala, vistas proyectadas desde el 3D, líneas ocultas, acotación
  automática, rótulos con campos y salida a PDF vectorial.
- **Corre en cualquier lado.** Es una web app estática: abrís el navegador y dibujás, o la instalás como app con su
  propia ventana y uso sin conexión. Tus dibujos son archivos `.cota` en tu disco. Abre y guarda DWG en el navegador.
- **Libre y abierto.** Apache-2.0. Usalo en el trabajo, en la facultad o en tu casa, modificalo y distribuilo.

## Para quién es

- **Ingenieros, proyectistas y estudiantes que usan CAD.** [**Abrilo en el navegador**](https://mxchristian17.github.io/cota/)
  y probalo con una pieza tuya. Si un DWG o STEP no abre bien,
  [mandánoslo](https://github.com/mxchristian17/cota/issues/new?template=file_compatibility.yml).
- **Desarrolladores.** Un motor CAD en TypeScript: geometría, un kernel B-rep exacto en WebAssembly, DWG en el
  navegador y agentes de IA que dibujan tipeando comandos. Una ⭐ ayuda a que otros lo encuentren; para aportar,
  empezá por [CONTRIBUTING.md](CONTRIBUTING.md) y los issues [`good first issue`](https://github.com/mxchristian17/cota/labels/good%20first%20issue).
- **Empresas y sponsors.** Cota es gratis e independiente. [Sponsorearlo](https://github.com/sponsors/mxchristian17)
  paga compatibilidad de archivos, funciones nuevas y correcciones. Para conversarlo, escribile a
  [Christian por LinkedIn](https://www.linkedin.com/in/orengiachristian).

## Hecho en Cota

| | | |
| --- | --- | --- |
| [![Disco de freno ventilado y perforado con su maza, espárragos y pinza de cuatro pistones](examples/freno-disco.png)](examples/README.md#disc-brake--3d-assembly) | [![Dos vigas IPE 100 empalmadas con chapas de testa y cuatro bulones](examples/empalme-ipe100.png)](examples/README.md#bolted-splice-of-two-ipe-100-beams--3d-assembly) | [![Lámina de un soporte de rodamiento con vistas proyectadas, cotas y rótulo](examples/soporte-rodamiento-lamina.png)](examples/README.md#bearing-support--3d-part-and-drawing-sheet) |
| Freno a disco: 23 sólidos hechos con comandos | Empalme abulonado de dos IPE 100 | Soporte de rodamiento: de la pieza 3D a la lámina acotada |

Cada ejemplo trae su archivo `.cota` y los comandos con que se hizo: ver [ejemplos](examples/README.md).

## Lo que Cota todavía no hace

- **Sin historial paramétrico ni restricciones de croquis** por ahora: los sólidos se editan directamente.
- **Sin ensambles con uniones ni movimiento** todavía (planificado).
- **STEP sólo se importa**; exportar STEP está como idea en el [roadmap](ROADMAP.md).
- **La exportación DWG y DXF** explota los bloques y deja afuera los layouts; los sólidos 3D leídos de DWG se abren
  como mallas. Detalle en [cobertura DWG y DXF](docs/dwg-coverage.md).
- **El panel de agentes de IA está en beta.** Revisá la geometría que propone.

Si algo de esto te frena, contalo en [Discussions](https://github.com/mxchristian17/cota/discussions): ayuda a
decidir qué sigue.

## Empezar

Abrí **<https://mxchristian17.github.io/cota/>**. Todo corre en tu navegador; nada se sube. Guardá con `SAVE`
(descarga un `.cota`) o elegí una carpeta de tu disco con `OPENFOLDER`. En Chrome o Edge, **Install app** lo deja en
su propia ventana, con acceso directo y uso sin conexión.

Tu primer dibujo en un minuto (escribí cada línea en la línea de comandos y apretá <kbd>Enter</kbd>):

```text
RECTANGLE 0,0 @100,60
EXTRUDE            clic en el rectángulo, Enter, 10
CYLINDER 30,30 10 30
VIEW SWISO
SUBTRACT           clic en la placa, Enter, clic en el cilindro, Enter
VSCURRENT SHADEDEDGES
```

Ya tenés una placa con un agujero. Seguí con la [guía de inicio](docs/getting-started.md) (en inglés). Para correrlo
localmente o con el servidor opcional, ver el [README en inglés](README.md#quick-start).

## Apoyar el proyecto

Cota es gratis y no tiene edición paga. Si lo usás vos o tu empresa, podés
[sponsorear su desarrollo en GitHub](https://github.com/sponsors/mxchristian17). Otras formas de ayudar, igual de
valiosas: una ⭐ en GitHub, un reporte de error con los pasos para reproducirlo, un pull request, o contarle a
alguien que dibuja para vivir que Cota existe.

## Licencia

Cota es creado y mantenido por **[Christian Orengia](https://github.com/mxchristian17)**, bajo la
[Licencia Apache 2.0](LICENSE). Privacidad, garantía, marcas y créditos: ver el [README en inglés](README.md#privacy).
