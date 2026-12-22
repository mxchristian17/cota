<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/cota-logo-dark.svg">
  <img alt="Cota" src="docs/images/cota-logo-light.svg" width="300">
</picture>

**Desenhe, modele, cote.**<br>
**Um CAD 2D + 3D gratuito e de código aberto que roda no navegador.**

Desenho por linha de comando, sólidos 3D reais e produção completa de pranchas:
sem instalar, sem conta, sem licença.

[English](README.md) · [Español](README.es.md) · Português

[**Experimente agora**](https://mxchristian17.github.io/cota/) ·
[**Tutorial em vídeo**](#tutorial-em-vídeo) ·
[Documentação (em inglês)](https://mxchristian17.github.io/cota/docs/) ·
[**Patrocine**](https://github.com/sponsors/mxchristian17)

[![Um quadro de bicicleta de estrada no Cota: o modelo 3D com sólidos exatos abertos de um STEP e sua prancha com vistas lateral e superior, cotas, tabela de peças, notas e carimbo](docs/images/hero.png)](examples/README.md#road-bike-frame-size-56--exact-solids-from-a-step-and-two-drawing-sheets)

</div>

## Por que o Cota

*Cota*, em espanhol, é a dimensão num desenho técnico: o número que transforma um esboço numa peça fabricável.

- **Funciona do jeito que quem usa CAD já trabalha.** Digite `LINE`, `CIRCLE`, `EXTRUDE`, `TRIM`… e siga as
  mensagens. Coordenadas absolutas, relativas e polares, snaps de objeto, orto, rastreamento, grips e botão direito
  como Enter. Se você já usou um CAD clássico de desktop, já sabe usar o Cota.
- **2D e 3D no mesmo desenho.** Perfis extrudados ou revolucionados em sólidos, booleanas, filetes e chanfros de
  arestas, rotação, espelhamento e matrizes em qualquer vista.
- **Do modelo à prancha.** Layouts com viewports em escala, vistas projetadas do 3D, linhas ocultas, cotagem
  automática, carimbos com campos e saída em PDF vetorial.
- **Roda em qualquer lugar.** É um app web estático: abra no navegador e desenhe, ou instale como app com janela
  própria e uso offline. Seus desenhos são arquivos `.cota` no seu disco. Abre e salva DWG no navegador.
- **Livre e aberto.** Apache-2.0. Use no trabalho, na faculdade ou em casa, modifique e distribua.

## Para quem é

- **Engenheiros, projetistas e estudantes que usam CAD.** [**Abra no navegador**](https://mxchristian17.github.io/cota/)
  e teste com uma peça sua. Se um DWG ou STEP não abrir direito,
  [envie para nós](https://github.com/mxchristian17/cota/issues/new?template=file_compatibility.yml).
- **Desenvolvedores.** Um motor CAD em TypeScript: geometria, um kernel B-rep exato em WebAssembly, DWG no navegador
  e agentes de IA que desenham digitando comandos. Uma ⭐ ajuda outras pessoas a encontrá-lo; para contribuir, comece
  pelo [CONTRIBUTING.md](CONTRIBUTING.md) e pelas issues [`good first issue`](https://github.com/mxchristian17/cota/labels/good%20first%20issue).
- **Empresas e patrocinadores.** O Cota é gratuito e independente. [Patrociná-lo](https://github.com/sponsors/mxchristian17)
  paga compatibilidade de arquivos, novos recursos e correções. Para conversar, fale com o
  [Christian no LinkedIn](https://www.linkedin.com/in/orengiachristian).

## Tutorial em vídeo

[![Tutorial em vídeo, o Cota do zero: uma escrivaninha de design modelada em 3D, sua lista de peças e suas pranchas cotadas, em 12 minutos](docs/images/tutorial-desk.jpg)](https://www.youtube.com/watch?v=-q8ApUwq-T8)

Da tela vazia a uma escrivaninha de design pronta em 12 minutos: comandos e coordenadas, camadas, sólidos, blocos e
cópias, a lista de peças, a prancha de conjunto, as pranchas das peças com cotas automáticas e o PDF. Narrado em
espanhol por uma voz sintética, com legendas em espanhol. Gravado no Cota 2.80.1.

## Feito no Cota

| | |
| --- | --- |
| [![Aparador de nogueira com tampo de travertino e detalhes de latão, renderizado em um estúdio de fotografia](docs/images/render-sideboard.jpg)](examples/README.md#sideboard--photorealistic-render) | [![Casa moderna com piscina e jardim, renderizada com sol e céu com nuvens](docs/images/render-house.jpg)](examples/README.md#house--photorealistic-render) |
| Aparador: render hiper-realista com luz de estúdio | Casa: render hiper-realista com sol, céu e nuvens |

| | | |
| --- | --- | --- |
| [![Disco de freio ventilado e furado com cubo, prisioneiros e pinça de quatro pistões](examples/freno-disco.png)](examples/README.md#disc-brake--3d-assembly) | [![Duas vigas IPE 100 emendadas com chapas de topo e quatro parafusos](examples/empalme-ipe100.png)](examples/README.md#bolted-splice-of-two-ipe-100-beams--3d-assembly) | [![Prancha de um suporte de rolamento com vistas projetadas, cotas e carimbo](examples/soporte-rodamiento-lamina.png)](examples/README.md#bearing-support--3d-part-and-drawing-sheet) |
| Freio a disco: 23 sólidos feitos com comandos | Emenda parafusada de duas IPE 100 | Suporte de rolamento: da peça 3D à prancha cotada |

Cada exemplo vem com seu arquivo `.cota` e como foi feito: veja os [exemplos](examples/README.md).

## O que o Cota ainda não faz

- **Sem restrições de esboço** por enquanto: os perfis são editados redesenhando-os. O
  [histórico do sólido](docs/guides/3d-modeling.md#solid-history) edita parâmetros, suprime e retrocede operações,
  mas não as reordena.
- **Sem montagens com juntas ou movimento** ainda (planejado).
- **O painel de agentes de IA está em beta.** Confira a geometria que ele propõe.

Se algo disso te impede, conte em [Discussions](https://github.com/mxchristian17/cota/discussions): ajuda a decidir
o que vem depois.

## Começar

Abra **<https://mxchristian17.github.io/cota/>**. Tudo roda no seu navegador; nada é enviado. Salve com `SAVE`
(baixa um `.cota`) ou escolha uma pasta do disco com `OPENFOLDER`. No Chrome ou no Edge, **Install app** coloca o
Cota numa janela própria, com atalho e uso offline.

Seu primeiro desenho em um minuto (digite cada linha na linha de comando e aperte <kbd>Enter</kbd>):

```text
RECTANGLE 0,0 @100,60
EXTRUDE            clique no retângulo, Enter, 10
CYLINDER 30,30 10 30
VIEW SWISO
SUBTRACT           clique na placa, Enter, clique no cilindro, Enter
VSCURRENT SHADEDEDGES
```

Pronto: uma placa com um furo. Continue com o [guia de início](docs/getting-started.md) (em inglês). Para rodar
localmente ou com o servidor opcional, veja o [README em inglês](README.md#quick-start).

## Apoie o projeto

O Cota é gratuito e não tem edição paga. Se você ou sua empresa usam, podem
[patrocinar o desenvolvimento no GitHub](https://github.com/sponsors/mxchristian17). Outras formas de ajudar, tão
valiosas quanto: uma ⭐ no GitHub, um relato de bug com os passos para reproduzir, um pull request, ou contar para
alguém que desenha profissionalmente que o Cota existe.

## Licença

O Cota é criado e mantido por **[Christian Orengia](https://github.com/mxchristian17)**, sob a
[Licença Apache 2.0](LICENSE). Privacidade, garantia, marcas e créditos: veja o [README em inglês](README.md#privacy).
