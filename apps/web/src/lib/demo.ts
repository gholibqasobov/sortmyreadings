import {
  ItemMeta,
  serializeItem,
  serializeTags,
  serializeTaxonomy,
  serializeYaml,
  type FileChange,
  type Item,
  type RefsFile,
  type Tag,
  type Taxonomy,
} from '@smr/core';

/** Generic starter structure for a brand-new library (no personal data). */
export function starterTaxonomy(): Taxonomy {
  return {
    areas: [
      {
        id: 'foundations',
        name: 'Foundations',
        color: 'indigo',
        description: 'Core architectures and learning principles.',
      },
      {
        id: 'reading-later',
        name: 'To sort later',
        color: 'amber',
        description: 'A parking spot while you decide.',
      },
    ],
  };
}

/**
 * A few specific, cross-cutting tags. Tags say *how* a work does something or *what it offers*;
 * the topic itself is already the place in the tree, so generic words ("RL", "Transformer") are avoided.
 */
export function starterTags(): Tag[] {
  return [
    {
      id: 'self-supervised',
      label: 'Self-supervised pretraining',
      color: 'teal',
      group: 'method',
      description: 'Learns representations without labels (masking, distillation, JEPA…).',
    },
    {
      id: 'learned-world-model',
      label: 'Learned world model',
      color: 'violet',
      group: 'method',
      description: 'A learned dynamics model that the agent plans or trains inside.',
    },
    {
      id: 'rl-in-sim',
      label: 'RL in simulation',
      color: 'orange',
      group: 'method',
      description: 'The policy is trained with reinforcement learning in a simulator.',
    },
    {
      id: 'sim2real',
      label: 'sim2real',
      color: 'green',
      group: 'sim',
      description: 'Shows transfer from simulation to a real robot or car.',
    },
    {
      id: 'dataset',
      label: 'New dataset',
      color: 'sky',
      group: 'type',
      description: 'Releases a dataset others can use.',
    },
    {
      id: 'benchmark',
      label: 'Benchmark',
      color: 'cyan',
      group: 'type',
      description: 'Defines tasks and metrics to compare methods.',
    },
    {
      id: 'survey',
      label: 'Survey',
      color: 'lime',
      group: 'type',
      description: 'Overview of a field.',
    },
    {
      id: 'toolkit',
      label: 'Library / tool',
      color: 'indigo',
      group: 'type',
      description: 'Software you can use directly.',
    },
  ];
}

export function starterFiles(name = 'My readings'): FileChange[] {
  return [
    { path: 'library.yaml', contents: serializeYaml({ name, version: 1 }) },
    { path: 'taxonomy.yaml', contents: serializeTaxonomy(starterTaxonomy()) },
    { path: 'tags.yaml', contents: serializeTags(starterTags()) },
    {
      path: 'README.md',
      contents:
        `# ${name}\n\nThis private repository is the data store for [SortMyReadings](https://gholibqasobov.github.io/sortmyreadings/).\n` +
        'Every item is a folder under `items/` with plain Markdown files, so it also opens nicely in Obsidian.\n',
    },
  ];
}

// ------------------------------------------------------------------ demo library

const A = (id: string, over: Partial<ItemMeta> & { summary?: string }): Item => {
  const { summary, ...rest } = over;
  return {
    ...ItemMeta.parse({
      id,
      kind: 'paper',
      title: id,
      addedAt: '2026-11-01T10:00:00.000Z',
      status: 'queue',
      ...rest,
    }),
    summary: summary ?? '',
  };
};

function demoItems(): { item: Item; notes?: string; refs?: RefsFile }[] {
  return [
    {
      item: A('arxiv-1706.03762', {
        title: 'Attention Is All You Need',
        authors: ['Ashish Vaswani', 'Noam Shazeer', 'Niki Parmar', 'Jakob Uszkoreit'],
        year: 2017,
        venue: 'Neural Information Processing Systems',
        ids: { arxiv: '1706.03762' },
        url: 'https://arxiv.org/abs/1706.03762',
        pdf: 'https://arxiv.org/pdf/1706.03762v7',
        abstract:
          'The dominant sequence transduction models are based on complex recurrent or convolutional neural networks. We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.',
        placements: ['foundations-transformers'],
        tags: [],
        status: 'read',
        readAt: '2026-11-03T10:00:00.000Z',
        links: [{ type: 'code', url: 'https://github.com/tensorflow/tensor2tensor', stars: 16000 }],
        summary:
          'Replaces recurrence with self-attention so every token can look at every other token in one step. Multi-head attention + positional encodings; trains much faster and parallelises well.\n\nWhy it matters to me: the backbone of almost every VLA/VLM I read.',
      }),
      notes:
        '# Attention Is All You Need\n\nKey idea: scaled dot-product attention, softmax(QKᵀ/√d)V.\n\n- multi-head = several attention "views" in parallel\n- positional encodings are sinusoidal\n\nCompare with [[arxiv-2010.11929|ViT]] which applies the same encoder to image patches.\n',
    },
    {
      item: A('arxiv-2010.11929', {
        title: 'An Image is Worth 16x16 Words: Transformers for Image Recognition at Scale',
        authors: ['Alexey Dosovitskiy', 'Lucas Beyer', 'Alexander Kolesnikov'],
        year: 2020,
        venue: 'International Conference on Learning Representations',
        ids: { arxiv: '2010.11929' },
        url: 'https://arxiv.org/abs/2010.11929',
        pdf: 'https://arxiv.org/pdf/2010.11929v2',
        abstract:
          'We show that a pure transformer applied directly to sequences of image patches can perform very well on image classification tasks.',
        placements: ['foundations-transformers'],
        tags: [],
        status: 'reading',
        openedAt: '2026-12-09T18:30:00.000Z',
        progress: { page: 4, pages: 22 },
      }),
      refs: { refs: [{ arxiv: '1706.03762' }, { arxiv: '1512.03385' }] },
    },
    {
      item: A('arxiv-1512.03385', {
        title: 'Deep Residual Learning for Image Recognition',
        authors: ['Kaiming He', 'Xiangyu Zhang', 'Shaoqing Ren', 'Jian Sun'],
        year: 2015,
        venue: 'Computer Vision and Pattern Recognition',
        ids: { arxiv: '1512.03385' },
        url: 'https://arxiv.org/abs/1512.03385',
        pdf: 'https://arxiv.org/pdf/1512.03385v1',
        abstract:
          'We present a residual learning framework to ease the training of networks that are substantially deeper than those used previously.',
        placements: ['foundations-cnns'],
        status: 'read',
        readAt: '2026-10-20T10:00:00.000Z',
      }),
    },
    {
      item: A('arxiv-2003.08934', {
        title: 'NeRF: Representing Scenes as Neural Radiance Fields for View Synthesis',
        authors: ['Ben Mildenhall', 'Pratul P. Srinivasan', 'Matthew Tancik'],
        year: 2020,
        venue: 'European Conference on Computer Vision',
        ids: { arxiv: '2003.08934' },
        url: 'https://arxiv.org/abs/2003.08934',
        pdf: 'https://arxiv.org/pdf/2003.08934v2',
        abstract:
          'We present a method that achieves state-of-the-art results for synthesizing novel views of complex scenes by optimizing an underlying continuous volumetric scene function using a sparse set of input views.',
        placements: ['3d-vision-neural-fields'],
        tags: ['nerf'],
        status: 'queue',
      }),
    },
    {
      item: A('arxiv-2308.04079', {
        title: '3D Gaussian Splatting for Real-Time Radiance Field Rendering',
        authors: ['Bernhard Kerbl', 'Georgios Kopanas', 'Thomas Leimkühler', 'George Drettakis'],
        year: 2023,
        venue: 'ACM Transactions on Graphics',
        ids: { arxiv: '2308.04079' },
        url: 'https://arxiv.org/abs/2308.04079',
        pdf: 'https://arxiv.org/pdf/2308.04079v1',
        abstract:
          'Radiance Field methods have recently revolutionized novel-view synthesis of scenes captured with multiple photos or videos. We introduce three key elements that allow us to achieve state-of-the-art visual quality while maintaining competitive training times and real-time rendering.',
        placements: ['3d-vision-neural-fields'],
        tags: ['3dgs'],
        priority: 'must-read',
        status: 'queue',
        links: [
          {
            type: 'code',
            url: 'https://github.com/graphdeco-inria/gaussian-splatting',
            stars: 21000,
          },
        ],
      }),
      refs: { refs: [{ arxiv: '2003.08934' }] },
    },
    {
      item: A('arxiv-1803.10122', {
        title: 'World Models',
        authors: ['David Ha', 'Jürgen Schmidhuber'],
        year: 2018,
        ids: { arxiv: '1803.10122' },
        url: 'https://arxiv.org/abs/1803.10122',
        pdf: 'https://arxiv.org/pdf/1803.10122v4',
        abstract:
          'We explore building generative neural network models of popular reinforcement learning environments. Our world model can be trained quickly in an unsupervised manner to learn a compressed spatial and temporal representation of the environment.',
        placements: ['world-models-latent'],
        tags: ['learned-world-model', 'rl-in-sim'],
        links: [{ type: 'project', url: 'https://worldmodels.github.io' }],
        status: 'read',
        readAt: '2026-11-20T10:00:00.000Z',
        summary:
          'VAE compresses frames → MDN-RNN predicts the next latent → tiny controller acts. The agent can even train "inside its dream".',
      }),
    },
    {
      item: A('arxiv-2301.04104', {
        title: 'Mastering Diverse Domains through World Models',
        authors: ['Danijar Hafner', 'Jurgis Pasukonis', 'Jimmy Ba', 'Timothy Lillicrap'],
        year: 2023,
        ids: { arxiv: '2301.04104' },
        url: 'https://arxiv.org/abs/2301.04104',
        pdf: 'https://arxiv.org/pdf/2301.04104v2',
        abstract:
          'Developing a general algorithm that learns to solve tasks across a wide range of applications has been a fundamental challenge in artificial intelligence. We present DreamerV3, a general algorithm that outperforms specialized methods across over 150 diverse tasks with a single configuration.',
        placements: ['world-models-latent'],
        tags: ['learned-world-model'],
        status: 'inbox',
        suggestedPlacements: ['world-models-latent'],
      }),
      refs: { refs: [{ arxiv: '1803.10122' }, { arxiv: '1706.03762' }] },
    },
    {
      item: A('gh-graphdeco-inria-gaussian-splatting', {
        kind: 'repo',
        title: 'graphdeco-inria/gaussian-splatting',
        description:
          'Original reference implementation of "3D Gaussian Splatting for Real-Time Radiance Field Rendering"',
        ids: { github: 'graphdeco-inria/gaussian-splatting' },
        url: 'https://github.com/graphdeco-inria/gaussian-splatting',
        thumbnail: 'https://opengraph.githubassets.com/1/graphdeco-inria/gaussian-splatting',
        links: [
          {
            type: 'code',
            url: 'https://github.com/graphdeco-inria/gaussian-splatting',
            stars: 21000,
          },
        ],
        status: 'inbox',
        paperHint: 'arxiv-2308.04079',
        sourceNote: 'code for 3DGS — try on our driving logs',
      }),
    },
    {
      item: A('note-jepa', {
        kind: 'note',
        title: 'Joint-Embedding Predictive Architecture (JEPA)',
        status: 'inbox',
        sourceNote: 'joint-embedding predictive architecture',
        summary:
          'Predict the *representation* of a masked/future part instead of its pixels. Related: world models, self-supervised learning.',
      }),
    },
  ];
}

export function demoFiles(): FileChange[] {
  const taxonomy: Taxonomy = {
    areas: [
      {
        id: 'foundations',
        name: 'Foundations',
        color: 'indigo',
        description: 'Architectures everything else builds on.',
        children: [
          { id: 'foundations-transformers', name: 'Transformers' },
          { id: 'foundations-cnns', name: 'Convolutional networks' },
        ],
      },
      {
        id: '3d-vision',
        name: '3D Vision',
        color: 'teal',
        description: 'Reconstructing and rendering the 3D world.',
        children: [{ id: '3d-vision-neural-fields', name: 'Neural fields & splatting' }],
      },
      {
        id: 'world-models',
        name: 'World Models',
        color: 'violet',
        description: 'Learning predictive models of environments.',
        children: [{ id: 'world-models-latent', name: 'Latent dynamics' }],
      },
    ],
  };
  const tags: Tag[] = [
    ...starterTags(),
    {
      id: 'nerf',
      label: 'NeRF',
      color: 'cyan',
      group: '3d',
      description: 'Scene as a neural radiance field.',
    },
    {
      id: '3dgs',
      label: 'Gaussian splatting',
      color: 'green',
      group: '3d',
      description: 'Scene as 3D Gaussians, rasterized in real time.',
    },
  ];
  const files: FileChange[] = [
    { path: 'library.yaml', contents: serializeYaml({ name: 'Demo library', version: 1 }) },
    { path: 'taxonomy.yaml', contents: serializeTaxonomy(taxonomy) },
    { path: 'tags.yaml', contents: serializeTags(tags) },
  ];
  for (const { item, notes, refs } of demoItems()) {
    files.push({ path: `items/${item.id}/item.md`, contents: serializeItem(item) });
    if (notes) files.push({ path: `items/${item.id}/notes.md`, contents: notes });
    if (refs)
      files.push({ path: `items/${item.id}/refs.json`, contents: JSON.stringify(refs, null, 1) });
  }
  return files;
}
