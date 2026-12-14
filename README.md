# extract-svg-icons

[![npm](https://img.shields.io/npm/v/extract-svg-icons.svg)](https://www.npmjs.com/package/extract-svg-icons)
[![AI Declaration: pair](https://img.shields.io/badge/䷼%20AI--DECLARATION-pair-ffedd5?labelColor=ffedd5)](./AI-DECLARATION.md)

Extract SVG icons from IconPark or iconfont projects.

## Installation

```shell
pnpm add -D extract-svg-icons
```

## Usage

```js
import { fromIconParkReactPackage, fromSVGSymbolScript } from 'extract-svg-icons'

// from IconPark hosted npm package
const icons = await fromIconParkReactPackage('/path/to/icon-park')

// from IconPark or iconfont hosted script
const icons = await fromSVGSymbolScript('// script content')
```

### Converts to Iconify JSON

```js
import { blankIconSet, cleanupSVG, SVG } from '@iconify/tools'
import { fromIconParkReactPackage } from 'extract-svg-icons'

const icons = await fromIconParkReactPackage('/path/to/icon-park')

const set = blankIconSet('icon-park')
for (const [name, value] of Object.entries(icons)) {
  const svg = new SVG(value)
  cleanupSVG(svg)
  set.fromSVG(name, svg)
}
return set.export()
```
