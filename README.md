# TeslaMate App

在手机和桌面查看 TeslaMate 的行程轨迹、驾驶曲线、充电记录和电池健康。使用者在浏览器中填写自己实例的 Grafana URL 和 API key，可以在多个实例间切换。

## Docker 快速开始

在项目根目录执行 `docker compose up -d --build`，然后打开 [http://localhost:3000](http://localhost:3000)。Compose 会从本仓库构建 Bun 镜像，首次构建需要联网下载依赖。本地文件存储随容器启动，缓存和分享快照保存在挂载到 `/data` 的命名卷中。

下面是完整的 `docker-compose.yml`，保存到与 `Dockerfile` 同一目录即可运行。

```yaml
services:
  teslamate-app:
    build: .
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      ORIGIN: ${ORIGIN:-http://localhost:3000}
    volumes:
      - teslamate-data:/data

volumes:
  teslamate-data:
```

从手机访问局域网主机或使用反向代理域名时，将 Compose 同级 `.env` 中的 `ORIGIN` 设为浏览器打开应用的完整源地址，包含协议、主机及非标准端口，例如 `https://trips.example.com`。然后运行 `docker compose up -d` 应用配置。

## 连接 TeslaMate

在设置中输入 TeslaMate **Grafana** 的基础 URL（包含部署子路径，如有）与可读取 TeslaMate 数据源的 Grafana service account token。连接信息保存在当前浏览器的本地存储中，查询时经应用服务端送往该实例。每台设备可各自配置。

浏览器会为每个实例记住最近的车辆列表和选中的车辆。再次打开时会先显示上次选择的车辆，同时在后台更新列表。如果该车已从列表中移除，会自动切换到最新列表中的第一辆车。

应用服务端直接访问使用者填写的 HTTP(S) 地址，支持 Grafana 子路径。如果应用与 Grafana 在同一 Docker 网络中，可在前端填写服务名，例如 `http://grafana:3000`。

可在详情中分享单次驾驶、单次充电或日行程。公开链接和快照使用相同路径，分别为 `/s/<car_hash>/d/<drive_id>.json`、`/s/<car_hash>/c/<charge_id>.json` 和 `/s/<car_hash>/s/<yymmdd>.json`。`car_hash` 与车辆的 `cache/<car_hash>/` 目录名相同。日行程按所选日期的本地时区生成。分享链接可直接访问，知道或猜到地址的访客都可查看快照。可在分享弹框中撤销本机创建的链接。备份数据卷或存储桶中的 `s/` 可保留已发布的分享。缓存位于 `cache/`。

服务端按实例和车辆保存 `updates.json`、`battery.json` 和 `charge.json`。`cache/` 下的 JSON 在写入时使用 gzip 压缩，读取时自动识别 gzip 和旧版普通 JSON。首次读取历史记录，之后按游标增量更新。读取软件更新时也会刷新当前版本的使用时长和充电次数。

### 查询性能索引

针对 TeslaMate v4.5.0，可在 TeslaMate 的 PostgreSQL 数据库中安装[查询索引](sql/teslamate-indexes.sql)，加速首页状态、行程列表、轨迹、充电类型和电池历史查询。使用表所有者账号从项目根目录执行以下命令，将连接串环境变量指向 TeslaMate 数据库。

```sh
psql "$TESLAMATE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f sql/teslamate-indexes.sql
```

脚本使用 `CREATE INDEX CONCURRENTLY`，请在自动提交模式下执行。大表首次建索引会占用磁盘和 I/O，可安排在低负载时段。正常完成后可重复执行。若建索引中断，先在 psql 中用 `\d 表名` 检查对应的 `tm_app_` 索引，删除标记为 `INVALID` 的索引后再重试。应用本身只需 Grafana 的读取权限。

## 使用 S3 或阿里云 OSS

在上面的 Compose 服务中，将下列项目加到已有的 `environment` 下。为私有存储桶准备允许读、写、删除对象的凭据，并通过部署环境或 Compose 的 `.env` 提供值。

```yaml
      STORAGE_DRIVER: s3
      S3_BUCKET: ${S3_BUCKET}
      S3_REGION: ${S3_REGION}
      S3_ACCESS_KEY_ID: ${S3_ACCESS_KEY_ID}
      S3_SECRET_ACCESS_KEY: ${S3_SECRET_ACCESS_KEY}
```

AWS S3 按桶和区域定位服务。其他 S3 兼容服务可以额外设置 `S3_ENDPOINT`，例如 `http://minio:9000`。临时凭据可通过 `S3_SESSION_TOKEN` 传入。

阿里云 OSS 使用 `STORAGE_DRIVER: oss`，例如杭州区域填写 `S3_REGION: cn-hangzhou`。应用会使用带桶名的虚拟主机地址，也可以通过 `S3_ENDPOINT` 指定完整的带桶名地址。更换后端时，请复制 `s/` 对象并保留相对路径，使已发布的链接继续可用。

## 部署到 Cloudflare Workers

1. 安装 Bun 1.4 以上版本及 Workers 构建所需的 Node.js 22.17 以上版本，在仓库根目录运行 `bun install --frozen-lockfile`。
2. 运行 `bunx wrangler login` 登录。若有多个账户，可在 `wrangler.jsonc` 中填写 `account_id`。
3. 首次部署时运行 `bunx wrangler r2 bucket create teslamate-app`。项目通过 `TESLAMATE_STORE` 绑定使用这个私有桶。
4. 运行 `bun run build:worker`，然后执行 `bunx wrangler deploy`。本地预览构建产物可使用 `bunx wrangler dev`。

## 本地开发

```sh
bun install --frozen-lockfile
bun run dev
bun run check
bun test
```

Bun 开发服务默认把数据写入工作目录的 `.data/`。生产构建与启动命令为 `bun run build` 和 `bun run start`。两种生产构建均先运行严格 TypeScript 检查，覆盖应用、Svelte 组件、Vite 配置和测试。
