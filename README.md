# 科隆大教堂 · 体素黄昏圣境

[在线体验优化版](https://129kkkl.github.io/offline-interactive-works/科隆大教堂_体素黄昏_优化版.html)

本仓库提供 Three.js 单文件离线场景的源码。安装 Node.js 22.13.0 或更高版本，在项目根目录运行以下命令。构建和校验的目标文件位于上一级目录 `../科隆大教堂_体素黄昏_离线版.html`。

```powershell
npm install
npm run check
```

建筑与环境均由程序化几何生成，不加载网络图片、字体、模型或纹理。

尺度按科隆大教堂公开尺寸：双塔 157 m、中殿屋脊 61 m、交叉塔 109 m。西立面有镂空八角尖顶、国王廊与三重凹进门廊。

## 渲染管线

- `src/world.js` 只负责确定性体素注册（校验与渲染共用）。
- `src/mesher.js` 用稀疏 greedy quad + 顶点 AO 把约 19 万方块压成一张静态网格（同材质 2×2×2 必须合成 6 个面）。
- `src/main.js` 用 Lambert + 一次 VSM 阴影绘制，并支持夜色/窗光/星空。云海用不受光的 Basic 材质，避免岛下发黑。
