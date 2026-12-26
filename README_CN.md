<div align="center">
  <img src="docs/hero.png" width="720" alt="open-3d-builds 界面预览" style="border-radius:16px">
  <h1>open-3d-builds</h1>
  <strong>单文件本地 3D Builds Studio —— 浏览器拖入 STL 即可检查网格、模拟 CoreXY 逐层打印与机械装配</strong>
  <p><em>无需账号、无需上传云端、零构建依赖，打开网页就能跑。</em></p>

  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square" alt="License: MIT"></a>
    <a href="https://androidzzt.github.io/open-3d-builds/"><img src="https://img.shields.io/badge/Demo-GitHub%20Pages-3fb950?style=flat-square" alt="Live Demo"></a>
    <img src="https://img.shields.io/badge/Dependencies-Zero-58a6ff?style=flat-square" alt="Zero Dependencies">
    <img src="https://img.shields.io/badge/Runtime-WebGL%20%2F%20Three.js-e6b85c?style=flat-square" alt="WebGL / Three.js">
  </p>

  <p>
    <a href="#为什么做这个">为什么做这个</a> &bull;
    <a href="#功能界面">功能界面</a> &bull;
    <a href="#快速上手">快速上手</a> &bull;
    <a href="#参数化-cad-示例">参数化 CAD</a> &bull;
    <a href="#实现原理">实现原理</a> &bull;
    <a href="README.md">English</a>
  </p>
</div>

---

## 为什么做这个

用 Python 或 OpenSCAD 写完一套 3D 打印件，导出一堆 `.stl` 文件之后，发给打印农场或者上机耗 4 小时料之前，你通常会卡在三件事上：

- 零件摆上热床什么样？悬垂和台阶逐层长出来稳不稳？
- 几个分件免胶水、免螺丝拼装起来，顺序对不对？
- 如果是带运动结构的机械件，转满 360° 到底会不会打齿卡死？

普通网页 STL 查看器只能对着一坨灰模转来转去，而云端 3D 构建平台大多绑着账号和远端算力。`open-3d-builds` 把整个可视化流程压进了一个静态 `index.html`，直接挂 GitHub Pages 或本地起个静态服务就能用。往窗口里拖入任意二进制或 ASCII `.stl`，立刻上 CoreXY 热床跑逐层打印模拟；默认还内置了一套 5 件套黑金日内瓦轮（Geneva Drive）机械桌搭，从打印、拼装到运转全链路可交互。

---

## 功能界面

<table>
  <tr>
    <td align="center"><strong>Build it — CoreXY 逐层打印模拟</strong></td>
    <td align="center"><strong>Build it — 免胶水卡扣拼装</strong></td>
  </tr>
  <tr>
    <td><img src="docs/build-print.png" width="100%" alt="CoreXY 逐层打印模拟"></td>
    <td><img src="docs/build-assemble.png" width="100%" alt="工作台分件拼装动画"></td>
  </tr>
  <tr>
    <td align="center"><strong>Try it — 日内瓦轮实时运动学</strong></td>
    <td align="center"><strong>Try it — 分层拆装与锁止透视</strong></td>
  </tr>
  <tr>
    <td><img src="docs/try-drive.png" width="100%" alt="四槽日内瓦轮实时运转"></td>
    <td><img src="docs/try-xray.png" width="100%" alt="半透明 X-Ray 锁止弧检查"></td>
  </tr>
</table>

- **拖入任意 `.stl` 即看即打**：支持二进制和 ASCII 格式、单件或多件同时拖入，在浏览器本地用 Three.js `STLLoader` 解析并自动摆上 CoreXY 热床，实时算出尺寸与三角面数，进度条拖到哪一层就切到哪一层。
- **内置三段式完整示例（`Editor` / `Build it` / `Try it`）**：默认在 `index.html` 中内嵌了一套可实打的四槽日内瓦轮桌搭，右上角一键切换 `EN / 中文`。
- **机械运动学验证**：支持单步 +90° 步进、正反转切换、Web Audio 合成的机械棘轮咔哒声、五件同轴爆炸图，以及半透明 X-Ray 透视检查 270° 月牙锁止弧间隙。

---

## 快速上手

### 方式一：直接打开在线 Demo

打开 **[androidzzt.github.io/open-3d-builds](https://androidzzt.github.io/open-3d-builds/)**，把本地 `.stl` 文件直接拖进浏览器窗口即可。文件只在浏览器内存解析，不会上传到任何服务器。

### 方式二：本地运行

```bash
git clone https://github.com/androidZzT/open-3d-builds.git
cd open-3d-builds
npm run serve
```

浏览器访问 `http://127.0.0.1:8799/` 即可。

> `npm run serve` 底层执行 `python3 -m http.server 8799 --bind 127.0.0.1`，换成 `npx serve`、`caddy`、`nginx` 或 GitHub Pages 都可以直接跑。

---

## 参数化 CAD 示例

内置示例不是手捏网格，而是由 [examples/geneva-drive/build_geneva_cad.py](examples/geneva-drive/build_geneva_cad.py) 从零算出来的——只用 Python 3 标准库，不装 `numpy`、`trimesh` 或 `cadquery`。

```bash
# 重新生成全部 5 个水密 STL + 双盘 3MF，并执行流形与 360° 运动学防干涉校验
npm run cad

# 将最新生成的 STL 重新打包进根目录单文件 index.html
npm run build
```

实测运行 `npm run cad` 的校验输出：

```text
=== WATERTIGHT MANIFOLD CHECK ===
  [PASS] 00_tolerance_gauge.stl           |  86.0x 22.0x 4.5mm |   768 tris | open=0 nm=0 | ~ 3.5g
  [PASS] 01_base_chassis_BLACK.stl        | 126.0x 82.0x23.0mm |  1188 tris | open=0 nm=0 | ~45.8g
  [PASS] 02_shaft_cap_BLACK_x1.stl        |  15.2x 15.2x 7.2mm |   500 tris | open=0 nm=0 | ~ 0.3g
  [PASS] 03_drive_crank_wheel_GOLD.stl    |  72.0x 72.0x12.4mm |  1964 tris | open=0 nm=0 | ~14.0g
  [PASS] 04_geneva_cross_wheel_GOLD.stl   |  63.6x 63.6x 6.0mm |  1328 tris | open=0 nm=0 | ~ 6.3g

Total assembled kit (5 printed pieces): 5,480 tris | ~66.6g PLA (no supports)

=== 360-DEGREE KINEMATIC CLEARANCE CHECK ===
  {'angles_checked': 360, 'collisions': 0, 'min_pin_clearance_mm': 0.345, 'min_lock_clearance_mm': 0.436}
```

[examples/geneva-drive/3mf](examples/geneva-drive/3mf) 目录下已经分盘排好双色 3MF（`plate1_matte_black.3mf` 哑光黑底盘/帽 + `plate2_silk_gold.3mf` 丝绸金双轮），普通单色机也能零换色废料直接出黑金拼色成品。

---

## 实现原理

1. **真实剖切平面打印生长**：`Build it` 阶段不是拿 Z 轴缩放糊弄，而是用 Three.js `Plane` 沿真实 Z 高度逐层剖切每个零件的网格，同时驱动 CoreXY 龙门架与喷头沿当前打印层实时走位。
2. **零依赖单文件产物**：[scripts/build_studio.mjs](scripts/build_studio.mjs) 把示例 `.stl` 转成 base64 内嵌到根目录 [index.html](index.html)（约 `378 KB`），通过 ES Module `importmap` 加载 Three.js。没有打包器、没有 `node_modules`、没有后端服务。
3. **纯 Python 水密建模与自检**：[examples/geneva-drive/build_geneva_cad.py](examples/geneva-drive/build_geneva_cad.py) 自己实现了耳切法多边形三角化、量化顶点焊接和有向半边计数（强制 `open=0`、`non-manifold=0`），导出前先跑满 360° 逐度防碰撞扫描，再落盘 STL 和 3MF。

---

## 边界说明

- **不是 G-code 切片软件。** CoreXY 动画用于设计复核与展示预览，真正上机打印仍需用 Bambu Studio、PrusaSlicer 或 OrcaSlicer 生成 G-code。
- **不是通用物理仿真引擎。** 拖入自定义 `.stl` 支持完整网格检查与 CoreXY 逐层打印模拟；分件拼装路径和机构运动学耦合是围绕内置日内瓦轮编写的，想挂自己的装配动画可以直接改 [scripts/build_studio.mjs](scripts/build_studio.mjs)。

---

## 目录结构

```text
open-3d-builds/
├── index.html                           # 编译好的单文件 Studio（GitHub Pages 入口）
├── package.json                         # cad / build / serve 脚本（零 npm 依赖）
├── scripts/
│   └── build_studio.mjs                 # 将示例 STL 打包进 index.html 的构建脚本
├── examples/
│   └── geneva-drive/
│       ├── build_geneva_cad.py          # 纯 Python 参数化 CAD + 水密/防干涉校验
│       ├── stl/                         # 5 个水密 STL（含公差测试片）
│       └── 3mf/                         # 双色分盘 3MF + 装配预览文件
├── docs/                                # README 头图与界面截图
├── README.md
├── README_CN.md
└── LICENSE
```

---

## 开源协议

[MIT](LICENSE)
