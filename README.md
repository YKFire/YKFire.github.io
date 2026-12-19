# [YKFire](https://ykfire.github.io/)

AI 应用开发、后端架构与系统设计的个人技术博客。使用 Jekyll 4 生成静态页面，原生 JavaScript 提供全文检索、主题切换和文章目录。

## 本地开发

环境需要 Ruby 3.4、Bundler 和 Python 3。

```sh
bundle install
bundle exec jekyll serve
```

## 写作

在 `_posts` 下创建 `YYYY-MM-DD-slug.md`，设置标题、日期、分类和标签。可用 `description` 指定摘要，`cover` 指定封面（1 至 18）。两组封面分别为 `assets/art/engineering.webp` 和 `assets/art/systems.webp`，按从左到右、从上到下编号。旧文章的摘要和封面记录在 `_data/notes.yml`，键名为文章文件名。

## 发布

运行 `bash tools/build.sh` 构建站点并检查链接、文章地址、全文搜索索引、订阅源与站点地图。推送到 `main` 后，GitHub Actions 通过检查即发布到 GitHub Pages。
