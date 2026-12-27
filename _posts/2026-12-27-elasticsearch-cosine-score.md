---
title: "从余弦相似度到 Elasticsearch Score：评分转换的适用边界"
author: ykfire
date: 2026-12-27 00:00:00 +0800
categories: [技术实践]
tags: [Elasticsearch, 向量检索, Java, 大模型]
description: "同一组向量，余弦相似度是 0.8，Elasticsearch 却返回 0.9。沿着评分机制向下推导，看看如何统一业务阈值，以及为什么混合检索不能直接套用转换公式。"
layout: post
toc: true
---

在语义检索场景中，经常需要根据向量相似度来判断两段文本是否足够接近。例如，一个意图识别系统原先使用余弦相似度进行匹配，后来将向量检索交给 Elasticsearch（以下简称 ES），原有的业务阈值便面临一个问题：能否直接使用 ES 返回的 `_score`？

假设原有阈值是 0.8，如果 ES 返回的 `_score` 也是 0.8，这两个 0.8 是同一个概念吗？

不一定。本文以 **Elasticsearch 8.15.0** 为讨论版本，从余弦相似度的数学定义出发，分析 ES 的向量评分机制、Java 中的评分适配方式，以及转换公式在实际工程中的适用边界。文中向量、索引和查询均为独立构造的示例。

## 一、余弦相似度是什么？

### 1. 向量的点积和模长

向量可以理解为一组有序的数值。文本经过 Embedding 模型编码后，也可以用一个高维向量来表示。

假设存在两个非零向量 a 和 b：

```text
a = (a₁, a₂, ..., aₙ)
b = (b₁, b₂, ..., bₙ)
```

它们的点积（Dot Product）和模长（Norm）分别为：

```text
a · b = Σ(aᵢ × bᵢ)

‖a‖ = √Σ(aᵢ²)
‖b‖ = √Σ(bᵢ²)
```

从几何角度来看，点积还可以表示为：

```text
a · b = ‖a‖ × ‖b‖ × cos(θ)
```

其中 θ 为两个向量之间的夹角。整理之后，就得到了余弦相似度的计算公式：

```text
                 a · b
cos(θ) = ─────────────────
            ‖a‖ × ‖b‖
```

### 2. 为什么需要除以模长？

假设查询向量 q = (1, 0)，有两个文档向量 d₁ = (4, 3) 和 d₂ = (8, 6)。

q 与 d₁ 的点积是 4，与 d₂ 的点积是 8。但 d₁ 和 d₂ 的方向完全相同，只是长度不同。如果仅使用点积进行比较，向量长度就会影响结果。

代入余弦公式：

```text
cos(q, d₁) = 4 / (1 × 5)  = 0.8
cos(q, d₂) = 8 / (1 × 10) = 0.8
```

余弦相似度消除了向量长度对计算结果的直接影响，度量的是方向上的接近程度。

当向量均经过 L2 归一化（即模长为 1）后，点积就等于余弦相似度。这也是很多向量检索系统可以利用点积实现高效计算的原因。

### 3. 余弦相似度的取值范围

根据公式，非零向量的余弦相似度范围为 [-1, 1]。

| 夹角 | 余弦相似度 | 几何意义 |
| --- | ---: | --- |
| 0° | 1 | 方向相同 |
| 90° | 0 | 向量正交 |
| 180° | -1 | 方向相反 |

这里需要注意两点：

1. 零向量没有确定的方向，余弦相似度无定义。
2. 向量的几何接近程度不等于经过校准的语义匹配概率。余弦为 0.8，不意味着有 80% 的概率属于同一意图。

## 二、Elasticsearch 如何计算向量分数？

### 1. dense_vector 与 cosine

ES 提供了 `dense_vector` 字段类型来存储稠密向量。对于本文讨论的浮点向量，可以通过以下 Mapping 配置余弦相似度：

```json
{
  "properties": {
    "embedding": {
      "type": "dense_vector",
      "dims": 2,
      "index": true,
      "similarity": "cosine",
      "index_options": {
        "type": "hnsw"
      }
    }
  }
}
```

根据 ES 8.15 的官方文档，当索引向量使用 cosine 时，ES 在索引阶段会对向量自动归一化，以便在内部利用点积计算相似度。这里显式指定普通 HNSW，而不是依赖默认的量化索引，便于后续隔离验证评分公式。

ES 返回的文档相关性分数需要是非负数。对于独立的 cosine 向量评分，其计算形式为：

```text
s = (1 + c) / 2
```

其中 c 是原始余弦相似度，s 是未加权的向量评分。这个线性映射将 [-1, 1] 转换到了 [0, 1]，并且保持了相似度的排序关系。

反过来，便可以从该评分中还原余弦：

```text
c = 2 × s - 1
```

注意，这里的 s 特指未经其他评分机制处理的 cosine 向量分数，不是任意检索结果的最终 `_score`。

### 2. 两种分数的对应关系

| 原始余弦相似度 | 未加权 ES 向量分数 |
| ---: | ---: |
| 1.0 | 1.0 |
| 0.8 | 0.9 |
| 0.6 | 0.8 |
| 0.0 | 0.5 |
| -0.8 | 0.1 |
| -1.0 | 0.0 |

回到开头的问题，如果 ES 返回 0.8，并且这个分数满足上述前提，那么对应的原始余弦实际上是 0.6。

假设原系统要求余弦相似度至少达到 0.8，直接使用 `_score >= 0.8` 就放宽了筛选条件。等价的纯向量评分阈值应该是 0.9。

## 三、业务系统中如何统一评分口径？

### 1. 区分三个分数

我认为，在设计检索接口时，至少需要区分三种含义：

| 分数 | 含义 | 对应范围 |
| --- | --- | --- |
| rawCosine | 原始余弦相似度 | [-1, 1] |
| vectorScore | 未加权的 ES cosine 向量评分 | [0, 1] |
| businessScore | 业务规则定义的相似度 | 取决于业务 |

例如，有的旧系统会将负余弦统一当作零：

```text
businessScore = max(rawCosine, 0)
```

这样可以得到 [0, 1] 范围内的业务分数。但这是一个业务规则，不是 ES 默认的行为，也不是数学上的余弦相似度本身。

如果两个向量的余弦分别是 -0.2 和 -0.8，经过这个规则后都会变成 0。也就是说，截断丢失了原有信息，无法从业务分数反推出真实的余弦。

因此，检索层返回原始评分口径，业务层独立决定是否截断，是更清晰的职责划分。

### 2. Java 评分适配器

可以将上述转换封装成一个简单的 Java 工具类。与无条件截断不同，下面的实现只允许微小的浮点误差；对于明显越界、NaN 和无穷大则直接拒绝，避免把异常评分伪装成正常数据。

```java
public final class CosineScoreAdapter {

    private static final double EPS = 1e-6;

    private CosineScoreAdapter() {}

    // 输入必须为未经加权、融合或其他变换的 cosine 向量评分
    public static double toRawCosine(double vectorScore) {
        double s = checked(vectorScore, 0.0, 1.0);
        return 2.0 * s - 1.0;
    }

    public static double toVectorScore(double rawCosine) {
        double c = checked(rawCosine, -1.0, 1.0);
        return (1.0 + c) / 2.0;
    }

    // 示例业务策略：将负余弦截断为零
    public static double toBusinessScore(double rawCosine) {
        return Math.max(checked(rawCosine, -1.0, 1.0), 0.0);
    }

    private static double checked(double value,
                                  double min, double max) {
        if (!Double.isFinite(value)
                || value < min - EPS || value > max + EPS) {
            throw new IllegalArgumentException(
                    "Invalid score: " + value);
        }
        return Math.max(min, Math.min(max, value));
    }
}
```

使用方式：

```java
double raw = CosineScoreAdapter.toRawCosine(0.9);
double biz = CosineScoreAdapter.toBusinessScore(raw);

boolean matched = raw >= 0.8;
```

这里比较的是原始余弦，而不是截断后的数值。实际边界附近还需要统一浮点容差策略，避免因微小的舍入误差而出现不一致的判断。

需要强调的是，参数范围检查只能过滤一部分错误输入。即使一个分数位于 [0, 1] 之间，也不代表它就是原始 cosine 评分。真正的输入约束必须由调用方保证。

### 3. 阈值应放在哪一层？

若目标是筛选余弦相似度至少为 0.8 的文档，存在两种方式：

- 在纯 cosine 向量评分上比较 0.9，即对应的 `_score` 阈值。
- 使用 kNN 查询的 `similarity: 0.8`，它针对评分映射和 boost 之前的相似度，而非最终 `_score`。

例如：

```json
{
  "size": 5,
  "knn": {
    "field": "embedding",
    "query_vector": [1, 0],
    "k": 5,
    "num_candidates": 20,
    "similarity": 0.8
  }
}
```

需要区分阈值与召回数量：kNN 仍然受到候选集合和 k 的限制；设置最低相似度不保证返回所有达到该阈值的文档。混合检索时，其他查询分支还可能返回未满足向量阈值的文档。

## 四、什么时候不能直接转换 _score？

### 1. Boost 改变了向量评分

假设某篇文档与查询向量的真实余弦相似度为 0.8，那么未经加权的 ES 向量评分为 0.9。

如果向量查询的 boost 设置为 0.5，则最终分数为：

```text
原始余弦：           0.8
未加权向量评分：     0.9
boost 后的评分：     0.9 × 0.5 = 0.45
错误地逆向转换：     2 × 0.45 - 1 = -0.1
错误的业务分数：     max(-0.1, 0) = 0
```

这个例子有意思的地方在于：0.45 仍然落在 [0, 1] 范围内，却并不是能够直接转换的 cosine 评分。

如果确认只有一个已知且大于零的乘法权重，可以先消除该权重再做逆变换。但对于一个通用业务接口，不应该仅凭最终分数去猜测评分链路。

### 2. BM25 和 KNN 混合检索

在混合检索场景中，关键词检索与向量检索可能同时参与排序。

ES 8.15 支持将顶层 `query` 和 `knn` 的加权评分进行累加。可以用以下形式描述一个同时命中两路查询的文档：

```text
最终 _score = α × BM25 分数 + β × 向量分数
```

BM25 的评分取决于词频、文档频率以及文档长度等因素，并不等同于余弦相似度，也没有固定的 [0, 1] 取值范围。

此时从一个最终分数无法唯一确定两路各自的原始值。而 RRF 等基于名次的融合方式也不保留这种数学映射。

一个比较稳妥的设计是分别保存语义相似度和最终排序评分，让前者负责业务阈值判断，后者负责结果排序。如有需要，可以只针对少量候选重新计算精确余弦。

### 3. 不同 similarity 或评分机制

| 情形 | 能否直接使用 2 × score - 1 |
| --- | --- |
| 浮点 cosine，单路、未加权评分 | 可以，精度仍需验证 |
| 浮点 dot_product，查询和文档向量均为单位向量，单路未加权 | 可以 |
| byte 类型的 dot_product | 不可以，评分尺度不同 |
| l2_norm、max_inner_product | 不可以，使用不同的评分函数 |
| 非 1 的 boost、混合检索、RRF | 不可以直接使用 |
| script_score、function_score、重排 | 取决于实际评分公式 |

对于量化索引，评分转换仍需区分搜索使用的近似值和原始浮点向量的精确余弦。HNSW 候选搜索是近似的，量化也可能引入数值误差；二者都需要单独评估。

**所以，能够还原某个评分的数值，不代表已经还原了精确的原始向量相似度，更不代表召回结果一定完整。**

## 五、如何验证转换公式？

仅查看 Mapping 是不够的。至少需要同时确认字段配置、实际发送出的查询 DSL，以及独立计算的相似度。

下面提供一个在独立 ES 8.15.0 实例上可复现的实验方案。所有数据均为合成样本，表格中的结果为数学推导的预期值，尚不是 ES 实际响应记录。

### 1. 创建实验索引并写入向量

在测试实例的 Kibana Dev Tools 中执行：

```http
PUT cosine-score-lab
{
  "settings": {
    "number_of_shards": 1,
    "number_of_replicas": 0
  },
  "mappings": {
    "properties": {
      "embedding": {
        "type": "dense_vector",
        "dims": 2,
        "index": true,
        "similarity": "cosine",
        "index_options": {
          "type": "hnsw"
        }
      }
    }
  }
}

POST cosine-score-lab/_bulk?refresh=true
{"index":{"_id":"a"}}
{"embedding":[1,0]}
{"index":{"_id":"b"}}
{"embedding":[4,3]}
{"index":{"_id":"c"}}
{"embedding":[0,1]}
{"index":{"_id":"d"}}
{"embedding":[-4,3]}
{"index":{"_id":"e"}}
{"embedding":[-1,0]}
```

为了减少其他变量的干扰，实验采用单分片、非量化浮点向量和五条文档。实际运行时注意使用空的专用测试索引，勿对生产索引执行此类操作。

### 2. 执行纯 KNN 查询

```http
POST cosine-score-lab/_search
{
  "size": 5,
  "knn": {
    "field": "embedding",
    "query_vector": [1, 0],
    "k": 5,
    "num_candidates": 20,
    "boost": 1.0
  }
}
```

根据前文公式，可以预先计算每个文档的结果：

| 文档 ID | 向量 | 原始余弦 | 预期 _score | 示例业务分数 |
| --- | --- | ---: | ---: | ---: |
| a | (1, 0) | 1 | 1 | 1 |
| b | (4, 3) | 0.8 | 0.9 | 0.8 |
| c | (0, 1) | 0 | 0.5 | 0 |
| d | (-4, 3) | -0.8 | 0.1 | 0 |
| e | (-1, 0) | -1 | 0 | 0 |

实际结果应考虑合理的浮点容差，例如 1e-5，并确认五条文档均被召回。

### 3. 使用 script_score 独立计算余弦

为了进一步验证，我们可以对同一批文档使用精确的 `cosineSimilarity` 函数，而不经过 HNSW 候选搜索。

```http
POST cosine-score-lab/_search
{
  "size": 5,
  "query": {
    "script_score": {
      "query": { "match_all": {} },
      "script": {
        "source": "cosineSimilarity(params.q, 'embedding') + 1.0",
        "params": { "q": [1, 0] }
      }
    }
  }
}
```

脚本中的 +1.0 将评分平移到 [0, 2]，使其保持非负。与 kNN cosine 的映射公式不同，因此需要减去 1 才能得到原始余弦。

针对相同文档 ID，验证：

```text
knnScore     = kNN 查询返回的 _score
scriptScore  = script_score 查询返回的 _score

rawFromKnn   = 2 × knnScore - 1
rawFromScript = scriptScore - 1

|rawFromKnn - rawFromScript| < 1e-5
```

这里使用 `match_all` 只是因为测试索引只有五条文档。实际大规模数据集中的精确脚本评分可能非常昂贵，应先缩小待计算的文档范围。

### 4. 设置反例，确认公式真的有边界

再重复第 2 步，将 `boost` 改成 0.5。对于 b 文档，预期 `_score` 约为 0.45，而第 3 步的独立余弦仍应接近 0.8。两者直接逆变换后的结果不再一致。

也可以在第 2 步的请求体中增加一个 `"query": {"match_all": {"boost": 0.2}}`。所有文档都命中这一查询分支，预期其最终分数比原向量分数增加约 0.2。这是用于隔离评分叠加行为的简化对照，不是 BM25 的真实测量结果。

完成这些测试后，再根据实际需求研究多分片、不同向量精度、量化索引，以及复杂查询下的评分与召回行为。

验证时可以从三个层面进行区分：

1. **字段：** 使用的向量字段、类型、相似度算法、索引精度是否符合预期？
2. **查询：** 最终分数来自单路向量评分，还是经过加权、融合或脚本处理？
3. **数据：** 对照同一组向量的精确余弦，数值误差、召回范围和业务阈值判断是否符合要求？

## 六、总结

关于 ES 的向量评分，转换公式本身并不复杂。真正值得关注的是，公式所接收的分数是否仍然具有原来的数学含义。

对于纯 cosine KNN，未加权分数和原始余弦之间可以进行线性转换；对于混合检索、加权评分及重排场景，则不能在缺少评分来源信息的情况下直接逆推。

在业务接口设计中，最好分别维护向量相似度、最终排序分数和业务分数，并明确它们的来源。即使将来切换检索引擎或引入新的排序策略，也能避免不同的评分语义被混在同一个字段中。

**比起统一所有分数的取值范围，更重要的是统一每一个分数的定义。**

## 参考资料

- [Elasticsearch 8.15 - Dense vector field type](https://www.elastic.co/guide/en/elasticsearch/reference/8.15/dense-vector.html)
- [Elasticsearch 8.15 - k-nearest neighbor (kNN) search](https://www.elastic.co/guide/en/elasticsearch/reference/8.15/knn-search.html)
- [Elasticsearch 8.15 - Script score query](https://www.elastic.co/guide/en/elasticsearch/reference/8.15/query-dsl-script-score-query.html)
