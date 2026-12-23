// build.cjs 가 만든 파일 — 손으로 고치지 않는다. 미리 넣는 측정값과 첫마디
window.CAST_PRACTICE = {
  "boyle": {
    "name": "보일 법칙",
    "level": "middle",
    "who": "중학생",
    "firstUtterance": "주사기를 누르면 안에 있는 입자들 크기가 작아져서 압력이 커지는 것 같아요.",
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
        "collisions": 234
      },
      {
        "P": 125,
        "V": 40.596,
        "PV": 5074.5,
        "avgSpeed": 152,
        "collisions": 275
      },
      {
        "P": 149.915,
        "V": 33.84918120268152,
        "PV": 5074.5,
        "avgSpeed": 148,
        "collisions": 360
      },
      {
        "P": 174.9,
        "V": 29.006861063464836,
        "PV": 5073.3,
        "avgSpeed": 152,
        "collisions": 414
      },
      {
        "P": 199.9,
        "V": 25.380190095047524,
        "PV": 5073.5,
        "avgSpeed": 150,
        "collisions": 477
      }
    ]
  },
  "vapor": {
    "name": "증기 압력",
    "level": "high",
    "who": "고등학생",
    "firstUtterance": "압력이 더 이상 안 변하니까, 이제 물 분자가 액체에서 나가지도 들어오지도 않는 거죠?",
    "other": {
      "file": "boyle.html",
      "name": "보일 법칙"
    },
    "points": [
      {
        "T": 35,
        "P": 5.57,
        "t": 42
      },
      {
        "T": 45,
        "P": 9.1,
        "t": 73
      },
      {
        "T": 55,
        "P": 15.27,
        "t": 105
      }
    ],
    "elapsed_s": 125
  }
};
