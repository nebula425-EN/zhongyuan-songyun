#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""图生 3D：从产品立体图生成 GLB 模型，下载到 generated/models/。
用法: python mm3d.py <image_path> <out_dir> <token> <product_id> [prompt]
"""
import sys, os, json, base64, importlib.util, time

SKILL = r"D:\WorkBuddy\versions\5.12.3\resources\app.asar.unpacked\resources\plugins\workbuddy-builtin\skills\buddy-multimodal-generation\scripts\buddy-multimodal-generation.py"

def load_mod():
    spec = importlib.util.spec_from_file_location("mm", SKILL)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m

def main():
    if len(sys.argv) < 5:
        print(json.dumps({"error": "USAGE: mm3d.py <image> <out_dir> <token> <product_id> [prompt]"}))
        sys.exit(1)
    img, outdir, token, pid = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
    prompt = sys.argv[5] if len(sys.argv) > 5 else ""
    m = load_mod()
    m._ensure_requests()
    requests = m.requests
    with open(img, "rb") as f:
        b64 = base64.b64encode(f.read()).decode()
    body = m._build_3d_body(prompt=prompt, model="3.1", image_url=None,
                            image_base64=b64, enable_pbr=True)
    cfg = m._PROVIDER_MAP["3d"]
    endpoint = m._DEFAULT_ENDPOINT
    print("[INFO] submit 3D for %s ..." % pid, file=sys.stderr)
    resp = m._call_api(endpoint, cfg["provider"], cfg["service"], cfg["version"],
                       cfg["submit_action"], body, token)
    job = resp.get("JobId")
    print("JOB", job, file=sys.stderr)
    if not job:
        print(json.dumps({"error": "NO_JOB_ID", "raw": resp}, ensure_ascii=False))
        return
    result = m._poll_job(endpoint, cfg["provider"], cfg["service"], cfg["version"],
                         cfg["query_action"], job, token, 5, 600)
    # 提取 GLB 下载 URL
    glb_url = None
    for k in ("ResultUrl", "ModelUrl", "ResultModelUrl", "ResultImageUrl", "ResultImage"):
        v = result.get(k)
        if v:
            if isinstance(v, list):
                glb_url = v[0]
            else:
                glb_url = v
            break
    if not glb_url:
        # 尝试从 raw result 找
        print("[WARN] no URL field, dumping result", file=sys.stderr)
        os.makedirs(outdir, exist_ok=True)
        p = os.path.join(outdir, "3d_result_%s.json" % pid)
        with open(p, "w", encoding="utf-8") as f:
            json.dump({"job_id": job, "result": result}, f, ensure_ascii=False, indent=2)
        print(json.dumps({"error": "NO_URL", "job_id": job, "saved": p, "result": result}, ensure_ascii=False))
        return
    print("[INFO] downloading GLB from %s ..." % glb_url[:80], file=sys.stderr)
    os.makedirs(outdir, exist_ok=True)
    glb_path = os.path.join(outdir, "model-%s.glb" % pid)
    r = requests.get(glb_url, timeout=120, stream=True)
    if r.status_code != 200:
        print(json.dumps({"error": "DOWNLOAD_FAIL", "status": r.status_code, "url": glb_url}, ensure_ascii=False))
        return
    with open(glb_path, "wb") as f:
        for chunk in r.iter_content(8192):
            f.write(chunk)
    size = os.path.getsize(glb_path)
    print("[INFO] saved %s (%d bytes)" % (glb_path, size), file=sys.stderr)
    print(json.dumps({"ok": True, "job_id": job, "product_id": pid,
                      "glb": glb_path, "size": size, "url": glb_url}, ensure_ascii=False))

if __name__ == "__main__":
    main()
