#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""批量去除智谱生图右下角"AI生成"水印（v2：精确框 + 边缘羽化）。
思路：
  1) 只在检测到水印特征（灰底+白字共存）时才处理；
  2) 用精确的 pill 框（不是大矩形），把框内用上方像素垂直拉伸填充；
  3) 用羽化 mask 把填充层与原图混合，边缘平滑过渡，避免硬边色块。
"""
import os, sys, glob
from PIL import Image, ImageFilter

# 精确 pill 框（1024 图实测 x∈[839,1014], y∈[947,1001]）；右/下留余量，保证采样点在框外
PILL = (0.812, 0.920, 0.996, 0.996)   # left, top, right, bottom
SMEAR = 6
FEATHER = 7

def has_watermark(im):
    im = im.convert('RGB'); W,H = im.size; px = im.load()
    l,t,r,b = int(W*PILL[0]),int(H*PILL[1]),int(W*PILL[2]),int(H*PILL[3])
    gray=white=total=0
    for y in range(t,b,max(1,(b-t)//60)):
        for x in range(l,r,max(1,(r-l)//60)):
            rr,gg,bb = px[x,y]; lum=(rr+gg+bb)/3; total+=1
            if 140<lum<190: gray+=1
            elif lum>242: white+=1
    if not total: return False
    return (gray/total)>0.30 and (white/total)>0.015

def clean(im):
    """按行取水印框左右两侧的背景样本做水平渐变插值填充，再羽化混合。
    对横向渐变背景（产品图/3D 图的米白背景）几乎无缝；右侧无样本时退回竖向插值。"""
    im = im.convert('RGB'); W,H = im.size
    l,t,r,b = int(W*PILL[0]),int(H*PILL[1]),int(W*PILL[2]),int(H*PILL[3])
    src = im.copy(); spx = src.load()
    fill = im.copy(); fpx = fill.load()
    top_y = max(0, t-1)
    lx = max(0, l-1)
    for y in range(t,b):
        lc = spx[lx, y]
        rc = spx[min(W-1, r+1), y] if r+1 <= W-1 else None
        if rc is not None and (r-l) > 0:
            span = max(1, (r-1)-l)
            for x in range(l,r):
                a = (x-l)/span
                fpx[x,y] = (int(lc[0]*(1-a)+rc[0]*a),
                            int(lc[1]*(1-a)+rc[1]*a),
                            int(lc[2]*(1-a)+rc[2]*a))
        else:
            tc = spx[min(W-1,l), top_y]
            for x in range(l,r):
                w1 = (y-top_y)+1e-6
                w2 = (x-lx)+1e-6
                s = w1+w2
                fpx[x,y] = (int((lc[0]*w1+tc[0]*w2)/s),
                            int((lc[1]*w1+tc[1]*w2)/s),
                            int((lc[2]*w1+tc[2]*w2)/s))
    mask = Image.new('L',(W,H),0); mpx = mask.load()
    for y in range(t,b):
        for x in range(l,r): mpx[x,y]=255
    mask = mask.filter(ImageFilter.GaussianBlur(FEATHER))
    return Image.composite(fill, im, mask)

def process(path, apply):
    try: im = Image.open(path)
    except Exception as e: return ('ERR',path,str(e))
    if not apply:
        return ('WM' if has_watermark(im) else 'CLEAN', path, '')
    # apply：这些图均来自智谱生图，右下角都有固定水印，直接按精确框清理
    out = clean(im)
    fmt = im.format or 'JPEG'
    kw = {'quality':95} if fmt.upper() in ('JPEG','JPG') else {}
    out.save(path, format=fmt, **kw)
    return ('FIXED',path,'')

def main():
    apply = '--apply' in sys.argv
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    if '--dir' in sys.argv:
        dirs = [os.path.join(root, sys.argv[sys.argv.index('--dir')+1])]
    else:
        dirs = [os.path.join(root,'assets'), os.path.join(root,'generated'),
                os.path.join(root,'generated','scenes'), os.path.join(root,'generated','threed')]
    files=[]
    for d in dirs:
        if not os.path.isdir(d): continue
        for ext in ('*.png','*.jpg','*.jpeg','*.webp'):
            files += glob.glob(os.path.join(d,ext))
    files=sorted(set(files))
    st={'WM':0,'CLEAN':0,'FIXED':0,'ERR':0}
    for f in files:
        k,p,e = process(f,apply); st[k]+=1
        if k in ('WM','FIXED','ERR'):
            print(f'[{k}] {os.path.relpath(p,root)} {e}')
    print(f'\n汇总：需处理={st["WM"]} 已清理={st["FIXED"]} 本就干净={st["CLEAN"]} 出错={st["ERR"]}')
    if not apply: print('（检测模式，加 --apply 执行）')

if __name__=='__main__': main()
