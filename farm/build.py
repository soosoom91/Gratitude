# game.src.html + weather2025.json -> index.html (날씨 데이터를 페이지 안에 넣어 한 파일로 만듭니다)
import json, pathlib
d = pathlib.Path(__file__).parent
KEEP = ['gurye', 'pyeongchang', 'seogwipo']
src = (d / 'game.src.html').read_text(encoding='utf-8')
wx = json.loads((d / 'weather2025.json').read_text(encoding='utf-8'))
wx = json.dumps({k: wx[k] for k in KEEP}, separators=(',', ':'))
(d / 'index.html').write_text(src.replace('__WX__', wx), encoding='utf-8')
print('index.html', len(src) + len(wx))
