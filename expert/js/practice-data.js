// build.cjs 가 만든 파일 — 손으로 고치지 않는다. 미리 넣는 측정값과 첫마디
window.CAST_PRACTICE = {
  "boyle": {
    "name": "보일 법칙",
    "level": "high",
    "who": "고등학생",
    "firstUtterance": "부피가 줄면 입자 크기도 같이 작아지니까, 부딪히는 횟수는 별로 안 변할 것 같아요.",
    "other": {
      "file": "vapor.html",
      "name": "증기 압력"
    },
    "points": [
      {
        "P": 101.3,
        "V": 50,
        "PV": 5065,
        "avgSpeed": 150,
        "collisions": 243
      },
      {
        "P": 125,
        "V": 40.5904,
        "PV": 5073.8,
        "avgSpeed": 149,
        "collisions": 295
      },
      {
        "P": 149.9,
        "V": 33.84923282188125,
        "PV": 5074,
        "avgSpeed": 151,
        "collisions": 353
      },
      {
        "P": 174.9,
        "V": 29.010291595197252,
        "PV": 5073.9,
        "avgSpeed": 152,
        "collisions": 409
      },
      {
        "P": 199.9,
        "V": 25.38219109554777,
        "PV": 5073.9,
        "avgSpeed": 149,
        "collisions": 471
      }
    ]
  },
  "vapor": {
    "name": "증기 압력",
    "level": "high",
    "who": "고등학생",
    "firstUtterance": "움직이긴 하는데, 두 곡선이 만났으니까 증발이랑 응축은 이제 둘 다 멈춘 것 같아요.",
    "other": {
      "file": "boyle.html",
      "name": "보일 법칙"
    },
    "points": [
      {
        "T": 35,
        "P": 5.59,
        "t": 40
      },
      {
        "T": 45,
        "P": 9.46,
        "t": 71
      },
      {
        "T": 55,
        "P": 15.5,
        "t": 103
      }
    ],
    "elapsed_s": 123
  }
};
