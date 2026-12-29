// Auto-generated from assets/survival-sprite-v2/sprite-kit.json (wasteland-v2, 110 PNGs)
export const WASTELAND_V2_MANIFEST = {
  "version": 1,
  "kitId": "wasteland-v2",
  "kitVersion": "1.1.1",
  "name": "末日求生 废土精致立绘全集 v2",
  "description": "NAI V5 批量生产的末日求生高精分层立绘全集：16套男女老幼与特色NPC素体（含37组情绪）、18套发型、20套废土派系与职业服装、14套配饰、2级战伤与剪影；全静态分发，玩家零凭据。",
  "mode": "layered",
  "width": 768,
  "height": 960,
  "silhouetteUrl": "./silhouette.png",
  "woundOverlays": {
    "minor": "./wounds/minor.png",
    "severe": "./wounds/severe.png",
    "moderate": "./wounds/minor.png"
  },
  "style": {
    "artStyle": "nai-anime",
    "generator": "NovelAI V5 (nai-diffusion-5-full)",
    "tintMode": "ink-preserving",
    "inkLumThreshold": 0.14,
    "hairSourceMidtone": 0.4386,
    "shadowOpacity": 0.24,
    "shadowBlur": 2.6,
    "referenceAnchors": {
      "crownY": 118,
      "foreheadW": 221,
      "earW": 243,
      "eyeY": 320,
      "neckW": 94,
      "shoulderY": 536,
      "shoulderW": 423
    }
  },
  "palettes": {
    "hair": [
      "#231f20",
      "#4a3528",
      "#8c694a",
      "#a9b0ba",
      "#8f3a36",
      "#33445a",
      "#d8c39e",
      "#5b6355",
      "#a85a38",
      "#d8dce2"
    ],
    "outfit": [
      "#5f5345",
      "#3d4c42",
      "#353e4a",
      "#6e4538",
      "#4b4540",
      "#7a7265",
      "#2d343b",
      "#6b5b4a"
    ]
  },
  "layers": [
    {
      "id": "hair_back",
      "label": "后发层（随前发联动）",
      "zIndex": 5,
      "required": false,
      "tintable": true,
      "paletteKey": "hair",
      "hiddenInUi": true,
      "parts": [
        {
          "id": "long_wavy_back",
          "label": "披散大波浪长发后发",
          "src": "./hair_back/long_wavy_back.png",
          "weight": 10,
          "meta": {
            "gender": "fem"
          }
        },
        {
          "id": "wolf_cut_back",
          "label": "野性狼尾中长碎发后发",
          "src": "./hair_back/wolf_cut_back.png",
          "weight": 9,
          "meta": {
            "gender": "unisex",
            "offsetY": -8
          }
        }
      ]
    },
    {
      "id": "base",
      "label": "脸型与身材素体",
      "zIndex": 10,
      "required": true,
      "tintable": false,
      "parts": [
        {
          "id": "fem_young",
          "label": "青年女性（25岁 · 瓜子脸 · 匀称）",
          "src": "./bases/fem_young.png",
          "weight": 10,
          "keywords": [
            "女",
            "青年女",
            "姑娘",
            "医生",
            "护士",
            "瓜子脸",
            "林医生",
            "白露",
            "林晚"
          ],
          "tags": [
            "fem",
            "young",
            "medium-bust",
            "pointed-face"
          ],
          "moodVariants": {
            "愤怒": "./bases/fem_young_angry.png",
            "喜悦": "./bases/fem_young_happy.png",
            "警惕": "./bases/fem_young_wary.png"
          },
          "meta": {
            "gender": "fem",
            "shortLabel": "青年女性 · 瓜子脸",
            "ageGroup": "25岁青年女性",
            "faceShape": "清秀瓜子脸",
            "bustLabel": "匀称适中",
            "defaultHeight": "average",
            "defaultBuild": "average",
            "defaultBust": "medium",
            "sleeveless": true,
            "anchors": {
              "crownY": 118,
              "foreheadW": 221,
              "earW": 243,
              "eyeY": 317,
              "neckW": 95,
              "shoulderY": 536,
              "shoulderW": 423
            },
            "recommended": {
              "hair": [
                "long_wavy",
                "ponytail",
                "bob"
              ],
              "outfit": [
                "medic",
                "tactical_vest",
                "fitted_jacket"
              ]
            }
          }
        },
        {
          "id": "fem_petite_flat",
          "label": "儿童（鹅蛋脸 · 纤细）",
          "src": "./bases/fem_petite_flat.png",
          "weight": 9,
          "keywords": [
            "儿童",
            "小姑娘",
            "小女孩",
            "娇小",
            "鹅蛋脸",
            "纤细女孩"
          ],
          "tags": [
            "fem",
            "young",
            "slim",
            "flat-bust",
            "oval-face",
            "child"
          ],
          "moodVariants": {
            "愤怒": "./bases/fem_petite_flat_angry.png",
            "喜悦": "./bases/fem_petite_flat_happy.png",
            "警惕": "./bases/fem_petite_flat_wary.png"
          },
          "meta": {
            "gender": "fem",
            "shortLabel": "儿童 · 鹅蛋脸",
            "ageGroup": "儿童",
            "faceShape": "精致鹅蛋脸",
            "bustLabel": "纤细",
            "defaultHeight": "short",
            "defaultBuild": "slim",
            "defaultBust": "flat",
            "sleeveless": true,
            "anchors": {
              "crownY": 140,
              "foreheadW": 203,
              "earW": 235,
              "eyeY": 321,
              "neckW": 84,
              "shoulderY": 513,
              "shoulderW": 336
            },
            "recommended": {
              "hair": [
                "twin_braid",
                "bob",
                "ponytail"
              ],
              "outfit": [
                "hoodie_worn",
                "scout"
              ]
            }
          },
          "excludes": [
            "tag:exposure"
          ]
        },
        {
          "id": "fem_curvy_round",
          "label": "丰满女性（25岁 · 圆润温柔脸 · 丰腴饱满）",
          "src": "./bases/fem_curvy_round.png",
          "weight": 9,
          "keywords": [
            "丰满",
            "丰腴",
            "饱满",
            "圆脸",
            "圆润脸",
            "大胸",
            "曲线",
            "肉感",
            "温柔女"
          ],
          "tags": [
            "fem",
            "young",
            "full-bust",
            "round-face"
          ],
          "moodVariants": {
            "愤怒": "./bases/fem_curvy_round_angry.png",
            "喜悦": "./bases/fem_curvy_round_happy.png",
            "警惕": "./bases/fem_curvy_round_wary.png"
          },
          "meta": {
            "gender": "fem",
            "shortLabel": "丰满女性 · 圆润脸",
            "ageGroup": "25岁丰腴女性",
            "faceShape": "柔和圆润脸",
            "bustLabel": "丰满饱满",
            "defaultHeight": "average",
            "defaultBuild": "average",
            "defaultBust": "full",
            "sleeveless": true,
            "anchors": {
              "crownY": 148,
              "foreheadW": 200,
              "earW": 228,
              "eyeY": 314,
              "neckW": 100,
              "shoulderY": 524,
              "shoulderW": 409
            },
            "recommended": {
              "hair": [
                "long_wavy",
                "long_straight",
                "bob"
              ],
              "outfit": [
                "knit_sweater",
                "fitted_jacket",
                "medic"
              ]
            }
          }
        },
        {
          "id": "fem_mature_full",
          "label": "成熟御姐（32岁 · 冷艳长脸 · 成熟丰满）",
          "src": "./bases/fem_mature_full.png",
          "weight": 9,
          "keywords": [
            "御姐",
            "冷艳",
            "高挑女",
            "长脸",
            "成熟丰满",
            "女队长",
            "大姐姐",
            "三十岁女"
          ],
          "tags": [
            "fem",
            "mature",
            "full-bust",
            "angular-face"
          ],
          "moodVariants": {
            "愤怒": "./bases/fem_mature_full_angry.png",
            "警惕": "./bases/fem_mature_full_wary.png"
          },
          "meta": {
            "gender": "fem",
            "shortLabel": "成熟御姐 · 冷艳脸",
            "ageGroup": "32岁成熟御姐",
            "faceShape": "冷艳棱角长脸",
            "bustLabel": "成熟丰满",
            "defaultHeight": "tall",
            "defaultBuild": "average",
            "defaultBust": "full",
            "sleeveless": true,
            "anchors": {
              "crownY": 144,
              "foreheadW": 201,
              "earW": 211,
              "eyeY": 313,
              "neckW": 110,
              "shoulderY": 536,
              "shoulderW": 430
            },
            "recommended": {
              "hair": [
                "long_straight",
                "long_wavy",
                "hair_bun"
              ],
              "outfit": [
                "fitted_jacket"
              ]
            }
          }
        },
        {
          "id": "fem_older",
          "label": "中年干练女（45岁 · 端正脸 · 沉稳）",
          "src": "./bases/fem_older.png",
          "weight": 8,
          "keywords": [
            "中年女",
            "阿姨",
            "大姐",
            "四十",
            "年长女",
            "老练女",
            "管理员"
          ],
          "tags": [
            "fem",
            "older",
            "medium-bust",
            "steady-face"
          ],
          "moodVariants": {
            "愤怒": "./bases/fem_older_angry.png",
            "警惕": "./bases/fem_older_wary.png"
          },
          "meta": {
            "gender": "fem",
            "shortLabel": "中年干练女 · 端正脸",
            "ageGroup": "45岁成熟女性",
            "faceShape": "沉稳端正脸",
            "bustLabel": "匀称适中",
            "defaultHeight": "average",
            "defaultBuild": "average",
            "defaultBust": "medium",
            "sleeveless": false,
            "anchors": {
              "crownY": 137,
              "foreheadW": 207,
              "earW": 224,
              "eyeY": 306,
              "neckW": 108,
              "shoulderY": 539,
              "shoulderW": 460
            },
            "recommended": {
              "hair": [
                "hair_bun",
                "older_short",
                "short"
              ],
              "outfit": [
                "medic",
                "work_overalls"
              ]
            }
          }
        },
        {
          "id": "fem_scarred",
          "label": "废土女战士（28岁 · 飒爽棱角脸 · 颊侧旧疤）",
          "src": "./bases/fem_scarred.png",
          "weight": 8,
          "keywords": [
            "女战士",
            "雇佣兵",
            "赏金猎人",
            "女斥候",
            "疤痕女",
            "飒爽",
            "战斗女"
          ],
          "tags": [
            "fem",
            "young",
            "fighter",
            "scarred"
          ],
          "moodVariants": {
            "愤怒": "./bases/fem_scarred_angry.png",
            "警惕": "./bases/fem_scarred_wary.png"
          },
          "meta": {
            "gender": "fem",
            "shortLabel": "女战士 · 疤痕飒爽",
            "ageGroup": "28岁废土战士",
            "faceShape": "飒爽棱角脸",
            "bustLabel": "匀称适中",
            "defaultHeight": "tall",
            "defaultBuild": "slim",
            "defaultBust": "medium",
            "sleeveless": true,
            "anchors": {
              "crownY": 118,
              "foreheadW": 221,
              "earW": 243,
              "eyeY": 317,
              "neckW": 95,
              "shoulderY": 532,
              "shoulderW": 410
            },
            "recommended": {
              "hair": [
                "wolf_cut",
                "ponytail",
                "short"
              ],
              "outfit": [
                "tactical_vest",
                "scout"
              ]
            }
          }
        },
        {
          "id": "fem_elder",
          "label": "避难所长者女（60岁 · 慈祥皱纹脸 · 老医者）",
          "src": "./bases/fem_elder.png",
          "weight": 7,
          "keywords": [
            "老奶奶",
            "老太太",
            "长者",
            "药师",
            "老医生",
            "婆婆",
            "六十",
            "年迈女"
          ],
          "tags": [
            "fem",
            "elder",
            "older"
          ],
          "moodVariants": {
            "愤怒": "./bases/fem_elder_angry.png",
            "喜悦": "./bases/fem_elder_happy.png"
          },
          "meta": {
            "gender": "fem",
            "shortLabel": "年长女性 · 慈祥长者",
            "ageGroup": "60岁年长女性",
            "faceShape": "慈祥沧桑脸",
            "bustLabel": "匀称适中",
            "defaultHeight": "short",
            "defaultBuild": "average",
            "defaultBust": "medium",
            "sleeveless": false,
            "anchors": {
              "crownY": 137,
              "foreheadW": 207,
              "earW": 224,
              "eyeY": 306,
              "neckW": 108,
              "shoulderY": 539,
              "shoulderW": 460
            },
            "recommended": {
              "hair": [
                "older_short",
                "hair_bun"
              ],
              "outfit": [
                "knit_sweater",
                "medic"
              ]
            }
          }
        },
        {
          "id": "youth_slim",
          "label": "少年清瘦（17岁 · 清秀少年脸 · 偏瘦）",
          "src": "./bases/youth_slim.png",
          "weight": 8,
          "keywords": [
            "少年",
            "阿七",
            "十几岁",
            "清瘦男",
            "瘦弱少年",
            "男孩",
            "学徒"
          ],
          "tags": [
            "masc",
            "youth",
            "slim"
          ],
          "moodVariants": {
            "愤怒": "./bases/youth_slim_angry.png",
            "喜悦": "./bases/youth_slim_happy.png",
            "警惕": "./bases/youth_slim_wary.png"
          },
          "meta": {
            "gender": "masc",
            "shortLabel": "清瘦少年 · 17岁",
            "ageGroup": "17岁清瘦少年",
            "faceShape": "清瘦少年脸",
            "bustLabel": "",
            "defaultHeight": "short",
            "defaultBuild": "slim",
            "defaultBust": "",
            "sleeveless": false,
            "anchors": {
              "crownY": 163,
              "foreheadW": 193,
              "earW": 228,
              "eyeY": 322,
              "neckW": 90,
              "shoulderY": 528,
              "shoulderW": 381
            },
            "recommended": {
              "hair": [
                "messy",
                "wolf_cut",
                "short"
              ],
              "outfit": [
                "engineer",
                "parka"
              ]
            }
          }
        },
        {
          "id": "masc_young",
          "label": "青年男性（26岁 · 俊朗棱角脸 · 精干）",
          "src": "./bases/masc_young.png",
          "weight": 10,
          "keywords": [
            "男",
            "青年男",
            "小伙",
            "工兵",
            "精干",
            "冷静男",
            "幸存者男"
          ],
          "tags": [
            "masc",
            "young"
          ],
          "moodVariants": {
            "愤怒": "./bases/masc_young_angry.png",
            "喜悦": "./bases/masc_young_happy.png",
            "警惕": "./bases/masc_young_wary.png"
          },
          "meta": {
            "gender": "masc",
            "shortLabel": "青年男性 · 棱角脸",
            "ageGroup": "26岁青年男性",
            "faceShape": "俊朗棱角脸",
            "bustLabel": "",
            "defaultHeight": "average",
            "defaultBuild": "average",
            "defaultBust": "",
            "sleeveless": false,
            "anchors": {
              "crownY": 123,
              "foreheadW": 216,
              "earW": 250,
              "eyeY": 304,
              "neckW": 138,
              "shoulderY": 549,
              "shoulderW": 539
            },
            "recommended": {
              "hair": [
                "short",
                "messy",
                "masc_slick"
              ],
              "outfit": [
                "engineer",
                "guard_uniform"
              ]
            }
          }
        },
        {
          "id": "masc_broad",
          "label": "魁梧硬汉（34岁 · 方颌宽肩 · 胡茬壮硕）",
          "src": "./bases/masc_broad.png",
          "weight": 9,
          "keywords": [
            "魁梧",
            "宽肩",
            "肌肉",
            "方脸",
            "方颌",
            "硬汉",
            "退伍老兵",
            "壮硕男",
            "守卫",
            "敦实",
            "三十",
            "三十多岁",
            "三十二",
            "三十五"
          ],
          "tags": [
            "masc",
            "mature",
            "stocky",
            "square-jaw"
          ],
          "moodVariants": {
            "愤怒": "./bases/masc_broad_angry.png",
            "警惕": "./bases/masc_broad_wary.png"
          },
          "meta": {
            "gender": "masc",
            "shortLabel": "魁梧硬汉 · 方颌宽肩",
            "ageGroup": "34岁魁梧男性",
            "faceShape": "刚毅方颌脸",
            "bustLabel": "",
            "defaultHeight": "tall",
            "defaultBuild": "stocky",
            "defaultBust": "",
            "sleeveless": false,
            "anchors": {
              "crownY": 129,
              "foreheadW": 204,
              "earW": 246,
              "eyeY": 302,
              "neckW": 172,
              "shoulderY": 550,
              "shoulderW": 566
            },
            "recommended": {
              "hair": [
                "masc_spiky",
                "short",
                "masc_slick"
              ],
              "outfit": [
                "guard_uniform",
                "engineer",
                "raider_armor"
              ]
            }
          }
        },
        {
          "id": "masc_older",
          "label": "年长硬汉（52岁 · 沧桑方脸 · 敦实）",
          "src": "./bases/masc_older.png",
          "weight": 9,
          "keywords": [
            "老陶",
            "老周",
            "大叔",
            "老人",
            "五十",
            "六十",
            "年长",
            "胡茬",
            "壮汉",
            "配电房老人",
            "行商"
          ],
          "tags": [
            "masc",
            "older",
            "stocky"
          ],
          "moodVariants": {
            "愤怒": "./bases/masc_older_angry.png",
            "警惕": "./bases/masc_older_wary.png"
          },
          "meta": {
            "gender": "masc",
            "shortLabel": "年长硬汉 · 沧桑大叔",
            "ageGroup": "52岁年长男性",
            "faceShape": "沧桑宽方脸",
            "bustLabel": "",
            "defaultHeight": "average",
            "defaultBuild": "stocky",
            "defaultBust": "",
            "sleeveless": false,
            "anchors": {
              "crownY": 146,
              "foreheadW": 207,
              "earW": 244,
              "eyeY": 298,
              "neckW": 170,
              "shoulderY": 541,
              "shoulderW": 578
            },
            "recommended": {
              "hair": [
                "older_short",
                "short",
                "masc_slick"
              ],
              "outfit": [
                "engineer",
                "parka",
                "trench_coat"
              ]
            }
          }
        },
        {
          "id": "masc_raider",
          "label": "疤面暴徒/老兵（38岁 · 刀疤凶悍脸 · 铁锈帮）",
          "src": "./bases/masc_raider.png",
          "weight": 8,
          "keywords": [
            "铁锈帮",
            "暴徒",
            "掠夺者",
            "疤面",
            "匪徒",
            "狙击手",
            "雇佣兵",
            "头目",
            "老兵"
          ],
          "tags": [
            "masc",
            "mature",
            "raider",
            "scarred"
          ],
          "moodVariants": {
            "愤怒": "./bases/masc_raider_angry.png",
            "警惕": "./bases/masc_raider_wary.png"
          },
          "meta": {
            "gender": "masc",
            "shortLabel": "疤面老兵 · 凶悍脸",
            "ageGroup": "38岁疤面老兵",
            "faceShape": "凶悍刀疤脸",
            "bustLabel": "",
            "defaultHeight": "tall",
            "defaultBuild": "stocky",
            "defaultBust": "",
            "sleeveless": false,
            "anchors": {
              "crownY": 129,
              "foreheadW": 204,
              "earW": 246,
              "eyeY": 302,
              "neckW": 172,
              "shoulderY": 550,
              "shoulderW": 566
            },
            "recommended": {
              "hair": [
                "masc_spiky",
                "messy",
                "wolf_cut"
              ],
              "outfit": [
                "raider_armor",
                "trench_coat"
              ]
            }
          }
        },
        {
          "id": "fem_cool_scholar",
          "label": "清冷研究员女（27岁 · 丹凤冷眸 · 知性）",
          "src": "./bases/fem_cool_scholar.png",
          "weight": 8,
          "keywords": [
            "研究员",
            "学者女",
            "科学家",
            "冷淡女",
            "清冷",
            "档案员",
            "圣女",
            "神秘女"
          ],
          "tags": [
            "fem",
            "young",
            "scholar",
            "cool"
          ],
          "moodVariants": {
            "愤怒": "./bases/fem_cool_scholar_angry.png",
            "警惕": "./bases/fem_cool_scholar_wary.png"
          },
          "meta": {
            "gender": "fem",
            "shortLabel": "清冷研究员 · 丹凤冷眸",
            "ageGroup": "27岁知性女性",
            "faceShape": "清冷瘦削脸",
            "bustLabel": "匀称适中",
            "defaultHeight": "tall",
            "defaultBuild": "slim",
            "defaultBust": "medium",
            "sleeveless": true,
            "anchors": {
              "crownY": 144,
              "foreheadW": 201,
              "earW": 211,
              "eyeY": 317,
              "neckW": 110,
              "shoulderY": 536,
              "shoulderW": 430
            },
            "recommended": {
              "hair": [
                "hime_cut",
                "long_straight",
                "hair_bun"
              ],
              "outfit": [
                "medic"
              ]
            }
          }
        },
        {
          "id": "fem_tough_tomboy",
          "label": "英气女工兵（23岁 · 剑眉爽朗 · 干练）",
          "src": "./bases/fem_tough_tomboy.png",
          "weight": 8,
          "keywords": [
            "假小子",
            "英气女",
            "女工兵",
            "女技师",
            "飒爽女",
            "短发女",
            "爽朗"
          ],
          "tags": [
            "fem",
            "young",
            "tomboy",
            "mechanic"
          ],
          "moodVariants": {
            "愤怒": "./bases/fem_tough_tomboy_angry.png",
            "喜悦": "./bases/fem_tough_tomboy_happy.png"
          },
          "meta": {
            "gender": "fem",
            "shortLabel": "英气女工兵 · 爽朗脸",
            "ageGroup": "23岁英气女性",
            "faceShape": "爽朗俊秀脸",
            "bustLabel": "匀称适中",
            "defaultHeight": "average",
            "defaultBuild": "slim",
            "defaultBust": "medium",
            "sleeveless": true,
            "anchors": {
              "crownY": 118,
              "foreheadW": 221,
              "earW": 243,
              "eyeY": 317,
              "neckW": 95,
              "shoulderY": 532,
              "shoulderW": 410
            },
            "recommended": {
              "hair": [
                "pixie_short",
                "wolf_cut",
                "short"
              ],
              "outfit": [
                "mechanic_jumpsuit",
                "work_overalls"
              ]
            }
          }
        },
        {
          "id": "masc_scholar",
          "label": "斯文男学者/军医（28岁 · 温和书卷脸 · 清秀）",
          "src": "./bases/masc_scholar.png",
          "weight": 9,
          "keywords": [
            "男医生",
            "学者",
            "斯文男",
            "书生",
            "研究员男",
            "掮客",
            "军师",
            "温和男"
          ],
          "tags": [
            "masc",
            "young",
            "scholar",
            "gentle"
          ],
          "moodVariants": {
            "警惕": "./bases/masc_scholar_wary.png",
            "喜悦": "./bases/masc_scholar_happy.png"
          },
          "meta": {
            "gender": "masc",
            "shortLabel": "斯文男学者 · 书卷脸",
            "ageGroup": "28岁文雅男性",
            "faceShape": "清秀书卷脸",
            "bustLabel": "",
            "defaultHeight": "average",
            "defaultBuild": "slim",
            "defaultBust": "",
            "sleeveless": false,
            "anchors": {
              "crownY": 123,
              "foreheadW": 216,
              "earW": 250,
              "eyeY": 307,
              "neckW": 138,
              "shoulderY": 549,
              "shoulderW": 539
            },
            "recommended": {
              "hair": [
                "masc_curtain",
                "masc_long_tied",
                "masc_slick"
              ],
              "outfit": [
                "formal_tattered",
                "trench_coat"
              ]
            }
          }
        },
        {
          "id": "masc_elder_sage",
          "label": "避难所老村长（66岁 · 银须沧桑脸 · 长老）",
          "src": "./bases/masc_elder_sage.png",
          "weight": 7,
          "keywords": [
            "老村长",
            "长老",
            "老爷子",
            "老爷爷",
            "六十",
            "七十",
            "老工匠",
            "老牧师",
            "年迈男"
          ],
          "tags": [
            "masc",
            "elder",
            "older",
            "sage"
          ],
          "moodVariants": {
            "愤怒": "./bases/masc_elder_sage_angry.png",
            "喜悦": "./bases/masc_elder_sage_happy.png"
          },
          "meta": {
            "gender": "masc",
            "shortLabel": "年迈长老 · 银须沧桑",
            "ageGroup": "66岁年迈长老",
            "faceShape": "慈威银须脸",
            "bustLabel": "",
            "defaultHeight": "average",
            "defaultBuild": "stocky",
            "defaultBust": "",
            "sleeveless": false,
            "anchors": {
              "crownY": 146,
              "foreheadW": 207,
              "earW": 244,
              "eyeY": 295,
              "neckW": 170,
              "shoulderY": 541,
              "shoulderW": 578
            },
            "recommended": {
              "hair": [
                "older_short",
                "masc_slick"
              ],
              "outfit": [
                "priest_robe",
                "parka",
                "trench_coat"
              ]
            }
          }
        }
      ]
    },
    {
      "id": "outfit",
      "label": "废土服装",
      "zIndex": 20,
      "required": false,
      "tintable": false,
      "parts": [
        {
          "id": "medic",
          "label": "战地白大褂与听诊器",
          "src": "./outfits/medic.png",
          "weight": 10,
          "keywords": [
            "医生",
            "医护",
            "急救",
            "药",
            "诊所",
            "护士",
            "白大褂",
            "听诊器"
          ],
          "tags": [
            "medic",
            "fem-friendly",
            "exposure"
          ],
          "meta": {
            "gender": "fem",
            "clipMode": "open_collar",
            "bustResponsive": false,
            "baseWidthClass": "fem",
            "intrinsicW": 466,
            "offsetY": -14
          }
        },
        {
          "id": "tactical_vest",
          "label": "修身暗绿战术背心与束带",
          "src": "./outfits/tactical_vest.png",
          "weight": 10,
          "keywords": [
            "战术背心",
            "修身",
            "束带",
            "轻甲",
            "女兵",
            "女斥候",
            "干练"
          ],
          "tags": [
            "fitted",
            "fem-friendly",
            "combat",
            "exposure"
          ],
          "meta": {
            "gender": "fem",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "fem",
            "intrinsicW": 490,
            "offsetY": -14
          }
        },
        {
          "id": "fitted_jacket",
          "label": "做旧短款机车皮夹克",
          "src": "./outfits/fitted_jacket.png",
          "weight": 10,
          "keywords": [
            "短款夹克",
            "修身皮衣",
            "女皮夹克",
            "机车",
            "御姐",
            "飒爽"
          ],
          "tags": [
            "fitted",
            "fem-friendly",
            "jacket"
          ],
          "meta": {
            "gender": "fem",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "fem",
            "intrinsicW": 510,
            "offsetY": -14
          }
        },
        {
          "id": "knit_sweater",
          "label": "粗针高领毛衣与斜挎带",
          "src": "./outfits/knit_sweater.png",
          "weight": 10,
          "keywords": [
            "毛衣",
            "高领",
            "针织",
            "柔和",
            "丰满",
            "居家",
            "避难所",
            "长者"
          ],
          "tags": [
            "fitted",
            "fem-friendly",
            "civilian"
          ],
          "meta": {
            "gender": "fem",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "fem",
            "intrinsicW": 450,
            "offsetY": -14
          }
        },
        {
          "id": "scout",
          "label": "荒原斥候防风斗篷与胸挂",
          "src": "./outfits/scout.png",
          "weight": 10,
          "keywords": [
            "斥候",
            "侦察",
            "斗篷",
            "拾荒",
            "轻装",
            "潜行",
            "狙击手"
          ],
          "tags": [
            "scout"
          ],
          "meta": {
            "gender": "fem",
            "clipMode": "rolled_sleeves",
            "bustResponsive": false,
            "baseWidthClass": "fem",
            "intrinsicW": 478,
            "offsetY": -14
          }
        },
        {
          "id": "engineer",
          "label": "做旧机修工装皮夹克",
          "src": "./outfits/engineer.png",
          "weight": 10,
          "keywords": [
            "工兵",
            "技师",
            "机械",
            "木工",
            "老陶",
            "皮夹克",
            "工装",
            "扳手"
          ],
          "tags": [
            "engineer",
            "heavy"
          ],
          "meta": {
            "gender": "masc",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "masc",
            "intrinsicW": 492,
            "offsetY": -14
          }
        },
        {
          "id": "parka",
          "label": "厚绒防寒求生派克大衣",
          "src": "./outfits/parka.png",
          "weight": 10,
          "keywords": [
            "大衣",
            "防寒",
            "寒流",
            "派克",
            "厚棉",
            "风雪",
            "守卫",
            "冲锋衣",
            "防风衣",
            "防水",
            "水利"
          ],
          "tags": [
            "parka",
            "heavy"
          ],
          "meta": {
            "gender": "masc",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "masc",
            "intrinsicW": 491,
            "offsetY": -14
          }
        },
        {
          "id": "hazmat",
          "label": "末日防辐射生化防护服",
          "src": "./outfits/hazmat.png",
          "weight": 8,
          "keywords": [
            "防护服",
            "生化",
            "辐射",
            "科研",
            "研究员",
            "化学",
            "毒区",
            "医疗"
          ],
          "tags": [
            "hazmat",
            "special-npc"
          ],
          "meta": {
            "gender": "masc",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "masc",
            "intrinsicW": 511,
            "offsetY": -14
          }
        },
        {
          "id": "raider_armor",
          "label": "铁锈帮废土护肩铆钉皮甲",
          "src": "./outfits/raider_armor.png",
          "weight": 9,
          "keywords": [
            "铁锈帮",
            "掠夺者",
            "暴徒",
            "皮甲",
            "护肩",
            "匪徒",
            "雇佣兵",
            "强盗"
          ],
          "tags": [
            "raider",
            "combat",
            "heavy"
          ],
          "meta": {
            "gender": "masc",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "masc",
            "intrinsicW": 561,
            "offsetY": -14
          }
        },
        {
          "id": "trench_coat",
          "label": "荒原行商长款风衣与围巾领",
          "src": "./outfits/trench_coat.png",
          "weight": 9,
          "keywords": [
            "行商",
            "商人",
            "商队",
            "风衣",
            "侦探",
            "学者",
            "情报",
            "流浪者"
          ],
          "tags": [
            "merchant",
            "special-npc"
          ],
          "meta": {
            "gender": "masc",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "masc",
            "intrinsicW": 506,
            "offsetY": -14
          }
        },
        {
          "id": "work_overalls",
          "label": "避难所帆布工装背带衫",
          "src": "./outfits/work_overalls.png",
          "weight": 9,
          "keywords": [
            "农夫",
            "木工",
            "工装",
            "背带裤",
            "拆柴",
            "菜圃",
            "后勤",
            "平民"
          ],
          "tags": [
            "worker",
            "civilian"
          ],
          "meta": {
            "gender": "fem",
            "clipMode": "open_collar",
            "bustResponsive": false,
            "baseWidthClass": "fem",
            "intrinsicW": 450,
            "offsetY": -14
          }
        },
        {
          "id": "hoodie_worn",
          "label": "破旧连帽卫衣与斜挎包",
          "src": "./outfits/hoodie_worn.png",
          "weight": 10,
          "keywords": [
            "卫衣",
            "连帽衫",
            "平民",
            "学生",
            "少年",
            "拾荒者",
            "流民"
          ],
          "tags": [
            "civilian",
            "youth"
          ],
          "meta": {
            "gender": "fem",
            "clipMode": "open_collar",
            "bustResponsive": false,
            "baseWidthClass": "fem",
            "intrinsicW": 433,
            "offsetY": -14
          }
        },
        {
          "id": "guard_uniform",
          "label": "旧世界战术防弹守卫服",
          "src": "./outfits/guard_uniform.png",
          "weight": 9,
          "keywords": [
            "守卫",
            "警卫",
            "保安",
            "士兵",
            "哨兵",
            "巡逻",
            "防弹衣",
            "军装",
            "队长"
          ],
          "tags": [
            "guard",
            "combat",
            "heavy"
          ],
          "meta": {
            "gender": "masc",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "masc",
            "intrinsicW": 506,
            "offsetY": -14
          }
        },
        {
          "id": "survivor_rags",
          "label": "拾荒流民拼布防风披肩",
          "src": "./outfits/survivor_rags.png",
          "weight": 9,
          "keywords": [
            "拾荒者",
            "流民",
            "难民",
            "破旧",
            "拼布",
            "平民",
            "底层"
          ],
          "tags": [
            "civilian",
            "scavenger"
          ],
          "meta": {
            "gender": "fem",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "fem",
            "intrinsicW": 426,
            "offsetY": -14
          }
        },
        {
          "id": "military_officer",
          "label": "旧世界军官呢绒大衣与肩章",
          "src": "./outfits/military_officer.png",
          "weight": 8,
          "keywords": [
            "军官",
            "指挥官",
            "营地首领",
            "军大衣",
            "派系",
            "领袖",
            "将军"
          ],
          "tags": [
            "officer",
            "faction",
            "heavy"
          ],
          "meta": {
            "gender": "masc",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "masc",
            "intrinsicW": 562,
            "offsetY": -14
          }
        },
        {
          "id": "mechanic_jumpsuit",
          "label": "避难所油污连体机修服",
          "src": "./outfits/mechanic_jumpsuit.png",
          "weight": 9,
          "keywords": [
            "机修",
            "连体服",
            "电工",
            "工程师",
            "发电厂",
            "修车",
            "技师"
          ],
          "tags": [
            "engineer",
            "worker"
          ],
          "meta": {
            "gender": "fem",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "fem",
            "intrinsicW": 429,
            "offsetY": -14
          }
        },
        {
          "id": "priest_robe",
          "label": "末日苦行教士灰褐披袍",
          "src": "./outfits/priest_robe.png",
          "weight": 8,
          "keywords": [
            "教士",
            "牧师",
            "祭司",
            "苦行",
            "教派",
            "神秘",
            "长老",
            "占卜"
          ],
          "tags": [
            "cult",
            "special-npc"
          ],
          "meta": {
            "gender": "masc",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "masc",
            "intrinsicW": 495,
            "offsetY": -14
          }
        },
        {
          "id": "formal_tattered",
          "label": "黑市掮客做旧西装马甲",
          "src": "./outfits/formal_tattered.png",
          "weight": 8,
          "keywords": [
            "掮客",
            "黑市",
            "西装",
            "马甲",
            "商人",
            "情报",
            "政客",
            "旧世界"
          ],
          "tags": [
            "merchant",
            "broker",
            "special-npc"
          ],
          "meta": {
            "gender": "masc",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "masc",
            "intrinsicW": 571,
            "offsetY": -14
          }
        },
        {
          "id": "nurse_field",
          "label": "营地蓝灰急救护理服",
          "src": "./outfits/nurse_field.png",
          "weight": 9,
          "keywords": [
            "护士",
            "护理",
            "急救员",
            "医务",
            "诊所",
            "后勤",
            "医疗"
          ],
          "tags": [
            "medic",
            "fem-friendly",
            "civilian"
          ],
          "meta": {
            "gender": "fem",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "fem",
            "intrinsicW": 447,
            "offsetY": -14
          }
        },
        {
          "id": "heavy_exo_vest",
          "label": "重装防爆护胸战甲",
          "src": "./outfits/heavy_exo_vest.png",
          "weight": 8,
          "keywords": [
            "重装",
            "防爆",
            "精英兵",
            "战甲",
            "守卫",
            "BOSS",
            "雇佣兵",
            "武装"
          ],
          "tags": [
            "combat",
            "heavy",
            "faction"
          ],
          "meta": {
            "gender": "masc",
            "clipMode": "standard",
            "bustResponsive": false,
            "baseWidthClass": "masc",
            "intrinsicW": 530,
            "offsetY": -14
          }
        }
      ]
    },
    {
      "id": "hair",
      "label": "发型与发色",
      "zIndex": 30,
      "required": true,
      "tintable": true,
      "paletteKey": "hair",
      "parts": [
        {
          "id": "long_wavy",
          "label": "披散大波浪长发",
          "src": "./hair_front/long_wavy.png",
          "weight": 10,
          "keywords": [
            "长发",
            "波浪",
            "卷发",
            "大波浪",
            "披散",
            "御姐",
            "丰满"
          ],
          "tags": [
            "long-hair",
            "fem-hair"
          ],
          "meta": {
            "gender": "fem",
            "linkedPart": {
              "hair_back": "long_wavy_back"
            }
          }
        },
        {
          "id": "short",
          "label": "干练层次短发",
          "src": "./hair_front/short.png",
          "weight": 11,
          "keywords": [
            "短发",
            "利落",
            "干练",
            "精干",
            "老陶",
            "士兵"
          ],
          "tags": [
            "short-hair",
            "unisex-hair"
          ],
          "meta": {
            "gender": "unisex",
            "scaleX": 1.0231,
            "scaleY": 1.0114,
            "offsetY": 6
          }
        },
        {
          "id": "messy",
          "label": "风尘凌乱碎发",
          "src": "./hair_front/messy.png",
          "weight": 10,
          "keywords": [
            "凌乱",
            "碎发",
            "蓬乱",
            "拾荒",
            "阿七",
            "少年",
            "斥候"
          ],
          "tags": [
            "messy-hair",
            "unisex-hair"
          ],
          "meta": {
            "gender": "unisex"
          }
        },
        {
          "id": "bob",
          "label": "齐肩微乱波波头",
          "src": "./hair_front/bob.png",
          "weight": 10,
          "keywords": [
            "齐肩",
            "中发",
            "披肩",
            "波波头",
            "少女",
            "女"
          ],
          "tags": [
            "bob-hair",
            "fem-hair"
          ],
          "meta": {
            "gender": "fem"
          }
        },
        {
          "id": "ponytail",
          "label": "利落高马尾",
          "src": "./hair_front/ponytail.png",
          "weight": 10,
          "keywords": [
            "马尾",
            "束发",
            "高马尾",
            "林医生",
            "女兵",
            "干练女"
          ],
          "tags": [
            "long-hair",
            "fem-hair"
          ],
          "meta": {
            "gender": "fem"
          }
        },
        {
          "id": "twin_braid",
          "label": "双麻花辫（空气刘海）",
          "src": "./hair_front/twin_braid.png",
          "weight": 9,
          "keywords": [
            "麻花辫",
            "双辫",
            "辫子",
            "少女",
            "娇小"
          ],
          "tags": [
            "braid-hair",
            "fem-hair"
          ],
          "meta": {
            "gender": "fem"
          }
        },
        {
          "id": "long_straight",
          "label": "柔顺中分长直发",
          "src": "./hair_front/long_straight.png",
          "weight": 9,
          "keywords": [
            "长直发",
            "黑长直",
            "中分",
            "直发",
            "清冷",
            "御姐"
          ],
          "tags": [
            "long-hair",
            "fem-hair"
          ],
          "meta": {
            "gender": "fem"
          }
        },
        {
          "id": "hair_bun",
          "label": "利落盘发丸子头",
          "src": "./hair_front/hair_bun.png",
          "weight": 9,
          "keywords": [
            "盘发",
            "丸子头",
            "发髻",
            "医护",
            "中年女",
            "长者",
            "端庄"
          ],
          "tags": [
            "bun-hair",
            "fem-hair"
          ],
          "meta": {
            "gender": "fem"
          }
        },
        {
          "id": "wolf_cut",
          "label": "野性狼尾中长碎发",
          "src": "./hair_front/wolf_cut.png",
          "weight": 9,
          "keywords": [
            "狼尾",
            "中长发",
            "不羁",
            "叛逆",
            "女战士",
            "斥候",
            "少年"
          ],
          "tags": [
            "medium-hair",
            "unisex-hair"
          ],
          "meta": {
            "gender": "unisex",
            "linkedPart": {
              "hair_back": "wolf_cut_back"
            }
          }
        },
        {
          "id": "masc_slick",
          "label": "成熟偏分大背头",
          "src": "./hair_front/masc_slick.png",
          "weight": 9,
          "keywords": [
            "背头",
            "偏分",
            "大背头",
            "行商",
            "首领",
            "队长",
            "成熟男"
          ],
          "tags": [
            "short-hair",
            "masc-hair"
          ],
          "meta": {
            "gender": "masc",
            "scaleX": 1.0231,
            "scaleY": 1.0114,
            "offsetY": 6
          }
        },
        {
          "id": "masc_spiky",
          "label": "硬朗短刺头",
          "src": "./hair_front/masc_spiky.png",
          "weight": 9,
          "keywords": [
            "刺头",
            "寸头",
            "硬汉",
            "铁锈帮",
            "暴徒",
            "士兵",
            "老兵"
          ],
          "tags": [
            "short-hair",
            "masc-hair"
          ],
          "meta": {
            "gender": "masc",
            "scaleX": 1.0231,
            "scaleY": 1.0114,
            "offsetY": 6
          }
        },
        {
          "id": "older_short",
          "label": "沧桑微卷中短发",
          "src": "./hair_front/older_short.png",
          "weight": 8,
          "keywords": [
            "沧桑",
            "微卷",
            "年长",
            "老陶",
            "大叔",
            "长者",
            "阿姨"
          ],
          "tags": [
            "short-hair",
            "unisex-hair",
            "older-hair"
          ],
          "meta": {
            "gender": "unisex",
            "scaleX": 1.0231,
            "scaleY": 1.0114,
            "offsetY": 6
          }
        },
        {
          "id": "twintails",
          "label": "活力双马尾",
          "src": "./hair_front/twintails.png",
          "weight": 9,
          "keywords": [
            "双马尾",
            "少女",
            "娇小",
            "活力",
            "元气",
            "拾荒妹"
          ],
          "tags": [
            "long-hair",
            "fem-hair",
            "youth-hair"
          ],
          "meta": {
            "gender": "fem"
          }
        },
        {
          "id": "hime_cut",
          "label": "冷艳姬发式公主切长发",
          "src": "./hair_front/hime_cut.png",
          "weight": 8,
          "keywords": [
            "公主切",
            "姬发式",
            "长直发",
            "大小姐",
            "研究员",
            "圣女",
            "神秘"
          ],
          "tags": [
            "long-hair",
            "fem-hair"
          ],
          "meta": {
            "gender": "fem"
          }
        },
        {
          "id": "side_braid",
          "label": "温柔侧编单麻花辫",
          "src": "./hair_front/side_braid.png",
          "weight": 9,
          "keywords": [
            "侧辫",
            "单辫",
            "麻花辫",
            "温柔",
            "大姐姐",
            "护理",
            "避难所"
          ],
          "tags": [
            "braid-hair",
            "fem-hair"
          ],
          "meta": {
            "gender": "fem"
          }
        },
        {
          "id": "pixie_short",
          "label": "飒爽精灵超短碎发",
          "src": "./hair_front/pixie_short.png",
          "weight": 9,
          "keywords": [
            "超短发",
            "精灵短发",
            "假小子",
            "英气",
            "女兵",
            "干练",
            "短发女"
          ],
          "tags": [
            "short-hair",
            "fem-hair"
          ],
          "meta": {
            "gender": "fem"
          }
        },
        {
          "id": "masc_long_tied",
          "label": "浪人半扎低马尾长发",
          "src": "./hair_front/masc_long_tied.png",
          "weight": 8,
          "keywords": [
            "男长发",
            "低马尾",
            "浪人",
            "半扎发",
            "独行侠",
            "狙击手",
            "神秘男"
          ],
          "tags": [
            "long-hair",
            "masc-hair"
          ],
          "meta": {
            "gender": "masc",
            "scaleX": 1.0231,
            "scaleY": 1.0114,
            "offsetY": 6
          }
        },
        {
          "id": "masc_curtain",
          "label": "斯文中分微分碎发",
          "src": "./hair_front/masc_curtain.png",
          "weight": 9,
          "keywords": [
            "中分",
            "微分碎发",
            "男医生",
            "斯文男",
            "青年男",
            "学者",
            "帅气"
          ],
          "tags": [
            "short-hair",
            "masc-hair"
          ],
          "meta": {
            "gender": "masc",
            "scaleX": 1.0231,
            "scaleY": 1.0114,
            "offsetY": 6
          }
        }
      ]
    },
    {
      "id": "gear",
      "label": "头颈配饰",
      "zIndex": 40,
      "required": false,
      "tintable": false,
      "parts": [
        {
          "id": "glasses",
          "label": "细框金属眼镜",
          "src": "./gear/glasses.png",
          "weight": 9,
          "keywords": [
            "眼镜",
            "医生",
            "斯文",
            "学者",
            "林医生",
            "研究员"
          ],
          "excludes": [
            "gear:goggles",
            "gear:eyepatch"
          ],
          "meta": {
            "gearAnchor": "eyes"
          }
        },
        {
          "id": "goggles",
          "label": "额头黄铜风镜",
          "src": "./gear/goggles.png",
          "weight": 10,
          "keywords": [
            "风镜",
            "护目镜",
            "焊镜",
            "技师",
            "工兵",
            "拾荒"
          ],
          "excludes": [
            "gear:glasses",
            "gear:beanie",
            "gear:beret_cap"
          ],
          "meta": {
            "gearAnchor": "forehead"
          }
        },
        {
          "id": "scarf",
          "label": "防尘战术围巾",
          "src": "./gear/scarf.png",
          "weight": 12,
          "keywords": [
            "围巾",
            "风沙",
            "防尘",
            "面巾",
            "寒流",
            "斥候"
          ],
          "excludes": [],
          "meta": {
            "gearAnchor": "neck"
          }
        },
        {
          "id": "headset",
          "label": "单耳战术通讯器",
          "src": "./gear/headset.png",
          "weight": 8,
          "keywords": [
            "耳机",
            "通讯",
            "电台",
            "斥候",
            "侦察",
            "哨兵"
          ],
          "excludes": [],
          "meta": {
            "gearAnchor": "ear_left"
          }
        },
        {
          "id": "mask_respirator",
          "label": "废土防毒半面罩",
          "src": "./gear/mask_respirator.png",
          "weight": 9,
          "keywords": [
            "面罩",
            "防毒",
            "口罩",
            "毒区",
            "掠夺者",
            "铁锈帮",
            "拾荒"
          ],
          "excludes": [],
          "meta": {
            "gearAnchor": "eyes"
          }
        },
        {
          "id": "eyepatch",
          "label": "黑色战术独眼眼罩",
          "src": "./gear/eyepatch.png",
          "weight": 7,
          "keywords": [
            "眼罩",
            "独眼",
            "疤面",
            "老兵",
            "雇佣兵",
            "掠夺者"
          ],
          "excludes": [
            "gear:glasses"
          ],
          "meta": {
            "gearAnchor": "eyes"
          }
        },
        {
          "id": "beanie",
          "label": "做旧针织冷帽",
          "src": "./gear/beanie.png",
          "weight": 9,
          "keywords": [
            "冷帽",
            "毛线帽",
            "帽子",
            "寒流",
            "拾荒",
            "少年",
            "工人"
          ],
          "excludes": [
            "gear:goggles",
            "gear:beret_cap"
          ],
          "meta": {
            "gearAnchor": "crown"
          }
        },
        {
          "id": "beret_cap",
          "label": "废土战地军帽",
          "src": "./gear/beret_cap.png",
          "weight": 8,
          "keywords": [
            "军帽",
            "鸭舌帽",
            "贝雷帽",
            "守卫",
            "队长",
            "士兵",
            "巡逻"
          ],
          "excludes": [
            "gear:goggles",
            "gear:beanie"
          ],
          "meta": {
            "gearAnchor": "crown"
          }
        },
        {
          "id": "round_glasses",
          "label": "复古圆框学者眼镜",
          "src": "./gear/round_glasses.png",
          "weight": 8,
          "keywords": [
            "圆眼镜",
            "学者",
            "老医者",
            "斯文",
            "教授",
            "博士",
            "药师"
          ],
          "excludes": [
            "gear:glasses",
            "gear:sunglasses",
            "gear:goggles",
            "gear:eyepatch",
            "gear:gas_mask_full"
          ],
          "meta": {
            "gearAnchor": "eyes"
          }
        },
        {
          "id": "sunglasses",
          "label": "暗色战术护目墨镜",
          "src": "./gear/sunglasses.png",
          "weight": 8,
          "keywords": [
            "墨镜",
            "太阳镜",
            "特工",
            "硬汉",
            "掮客",
            "冷酷",
            "狙击手"
          ],
          "excludes": [
            "gear:glasses",
            "gear:round_glasses",
            "gear:goggles",
            "gear:eyepatch",
            "gear:gas_mask_full"
          ],
          "meta": {
            "gearAnchor": "eyes"
          }
        },
        {
          "id": "gas_mask_full",
          "label": "旧世界全罩工业防毒面具",
          "src": "./gear/gas_mask_full.png",
          "weight": 7,
          "keywords": [
            "防毒面具",
            "全罩面具",
            "毒区",
            "生化兵",
            "辐射",
            "神秘人",
            "面具"
          ],
          "excludes": [
            "gear:glasses",
            "gear:round_glasses",
            "gear:sunglasses",
            "gear:goggles",
            "gear:eyepatch",
            "gear:mask_respirator",
            "gear:bandana_mask"
          ],
          "meta": {
            "gearAnchor": "eyes"
          }
        },
        {
          "id": "bandana_mask",
          "label": "废土遮面方巾面罩",
          "src": "./gear/bandana_mask.png",
          "weight": 9,
          "keywords": [
            "面巾",
            "蒙面",
            "方巾",
            "沙暴",
            "掠夺者",
            "潜行",
            "斥候",
            "匪徒"
          ],
          "excludes": [
            "gear:mask_respirator",
            "gear:gas_mask_full"
          ],
          "meta": {
            "gearAnchor": "eyes"
          }
        },
        {
          "id": "tactical_helmet",
          "label": "旧世界战术防弹钢盔",
          "src": "./gear/tactical_helmet.png",
          "weight": 8,
          "keywords": [
            "钢盔",
            "头盔",
            "防弹盔",
            "士兵",
            "守卫",
            "重装",
            "佣兵",
            "军方"
          ],
          "excludes": [
            "gear:goggles",
            "gear:beanie",
            "gear:beret_cap",
            "gear:bandage_head"
          ],
          "meta": {
            "gearAnchor": "crown"
          }
        },
        {
          "id": "bandage_head",
          "label": "战地额头医用绷带",
          "src": "./gear/bandage_head.png",
          "weight": 7,
          "keywords": [
            "绷带",
            "伤员",
            "受伤",
            "包扎",
            "病号",
            "缠头"
          ],
          "excludes": [
            "gear:goggles",
            "gear:beanie",
            "gear:beret_cap",
            "gear:tactical_helmet"
          ],
          "meta": {
            "gearAnchor": "forehead"
          }
        }
      ]
    }
  ]
};
