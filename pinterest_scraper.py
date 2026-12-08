#!/usr/bin/env python3
"""
Pinterest Image Scraper
Dùng Selenium headless Chrome crawl ảnh từ Pinterest theo keyword,
tải về máy bằng ThreadPoolExecutor, in JSON progress ra stdout.

Usage:
    python pinterest_scraper.py --keyword "vietnam portrait" --count 20 --output ./images/vietnam_portrait
"""

import argparse
import hashlib
import json
import logging
import os
import random
import re
import string
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urlparse

import requests
from selenium import webdriver
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from webdriver_manager.chrome import ChromeDriverManager

# ── Logging: CHI ghi file, KHONG in stdout ──────────────────────────────
LOG_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'scraper.log')
logging.basicConfig(
    filename=LOG_FILE,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)
logger = logging.getLogger(__name__)


def print_progress(downloaded, total):
    """In 1 dong JSON progress ra stdout."""
    sys.stdout.write(json.dumps({"downloaded": downloaded, "total": total}) + "\n")
    sys.stdout.flush()


def upgrade_to_736(url):
    """Nang cap thumbnail Pinterest len 736x."""
    if not url:
        return url
    # Pinterest URL pattern: /75x75_RS/ or /236x/ or /474x/ -> /736x/
    upgraded = re.sub(r'/\d+x\d*(?:_RS)?/', '/736x/', url)
    return upgraded


def collect_image_urls(keyword, count, used_urls=None, max_scroll=80):
    """Dung Selenium scroll Pinterest search page, thu thap URL anh.
    used_urls: set URL da tai truoc do — scroll them neu chua du anh moi."""
    if used_urls is None:
        used_urls = set()

    logger.info(f"Starting Selenium for keyword: {keyword}, target: {count}, known used: {len(used_urls)}")

    chrome_options = Options()
    chrome_options.add_argument('--headless')
    chrome_options.add_argument('--no-sandbox')
    chrome_options.add_argument('--disable-dev-shm-usage')
    chrome_options.add_argument('--disable-gpu')
    chrome_options.add_argument('--window-size=1920,1080')
    chrome_options.add_argument('--disable-blink-features=AutomationControlled')
    chrome_options.add_argument('--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
                                'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36')

    try:
        service = Service(ChromeDriverManager().install())
        driver = webdriver.Chrome(service=service, options=chrome_options)
    except Exception as e:
        logger.error(f"Cannot start Chrome: {e}")
        raise

    urls = set()
    new_urls = set()
    try:
        search_url = f"https://www.pinterest.com/search/pins/?q={requests.utils.quote(keyword)}"
        driver.get(search_url)
        time.sleep(3)

        last_new_count = 0
        no_new_count = 0

        for scroll_i in range(max_scroll):
            # Thu thap img src tu cac pin
            try:
                images = driver.find_elements(By.CSS_SELECTOR, 'img[src*="pinimg.com"]')
                for img in images:
                    try:
                        src = img.get_attribute('src')
                    except Exception:
                        continue
                    if src and 'pinimg.com' in src:
                        upgraded = upgrade_to_736(src)
                        urls.add(upgraded)
                        if upgraded not in used_urls:
                            new_urls.add(upgraded)
            except Exception:
                pass

            # Du anh moi → dung
            if len(new_urls) >= count * 2:
                break

            # Scroll xuong
            driver.execute_script("window.scrollTo(0, document.body.scrollHeight);")
            time.sleep(1.5)

            # Kiem tra co URL MOI khong (so voi used)
            if len(new_urls) == last_new_count:
                no_new_count += 1
                if no_new_count >= 8:
                    logger.info(f"No new (unseen) images after {no_new_count} scrolls, stopping.")
                    break
            else:
                no_new_count = 0
            last_new_count = len(new_urls)

    except Exception as e:
        logger.error(f"Selenium error: {e}")
    finally:
        try:
            driver.quit()
        except Exception:
            pass

    logger.info(f"Collected {len(urls)} total, {len(new_urls)} new URLs for '{keyword}'")
    return list(new_urls)


def download_one(url, filepath, used_hashes, hash_lock, min_size=10240):
    """Download 1 anh. Check MD5 trung voi used_hashes truoc khi luu."""
    try:
        resp = requests.get(url, timeout=30, headers={
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
                          'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        })
        resp.raise_for_status()

        content = resp.content
        if len(content) < min_size:
            logger.info(f"Skipped (too small {len(content)} bytes): {url}")
            return False

        # Tinh MD5 tu content
        file_hash = hashlib.md5(content).hexdigest()

        # Check trung trong thread-safe
        with hash_lock:
            if file_hash in used_hashes:
                logger.info(f"Skipped (duplicate hash {file_hash[:8]}): {url}")
                return False
            used_hashes.add(file_hash)

        with open(filepath, 'wb') as f:
            f.write(content)
        return True

    except Exception as e:
        logger.error(f"Download failed: {url} - {e}")
        return False


def main():
    parser = argparse.ArgumentParser(description='Pinterest Image Scraper')
    parser.add_argument('--keyword', required=True, help='Search keyword')
    parser.add_argument('--count', type=int, default=20, help='Number of images to download')
    parser.add_argument('--output', required=True, help='Output directory')
    args = parser.parse_args()

    keyword = args.keyword
    count = args.count
    output_dir = args.output

    os.makedirs(output_dir, exist_ok=True)

    # File luu URL da download
    used_file = os.path.join(os.path.dirname(output_dir), 'pinterest-used-urls.txt')
    used_urls = set()
    try:
        if os.path.exists(used_file):
            with open(used_file, 'r', encoding='utf-8') as f:
                for line in f:
                    line = line.strip()
                    if line:
                        used_urls.add(line)
    except Exception:
        pass

    # File luu MD5 hash cac anh da download (tranh trung noi dung)
    hash_file = os.path.join(os.path.dirname(output_dir), 'pinterest-used-hashes.txt')
    used_hashes = set()
    try:
        if os.path.exists(hash_file):
            with open(hash_file, 'r', encoding='utf-8') as f:
                for line in f:
                    line = line.strip()
                    if line:
                        used_hashes.add(line)
    except Exception:
        pass

    logger.info(f"Loaded {len(used_urls)} used URLs, {len(used_hashes)} used hashes from cache")
    logger.info(f"=== Job start: keyword='{keyword}', count={count}, output='{output_dir}' ===")

    # Buoc 1: Crawl URLs bang Selenium (da loc used_urls ben trong)
    new_urls = collect_image_urls(keyword, count, used_urls=used_urls)
    if not new_urls:
        logger.error("No new image URLs collected")
        print_progress(0, count)
        sys.exit(0)

    # Buoc 2: Download song song bang ThreadPoolExecutor
    downloaded = 0
    total = count
    print_progress(downloaded, total)

    def make_unique_name():
        ts = int(time.time() * 1000)
        rnd = ''.join(random.choices(string.ascii_lowercase + string.digits, k=6))
        return f"pin_{ts}_{rnd}.jpg"

    # Chuyen danh sach URL thanh tasks
    tasks = []
    for url in new_urls:
        filepath = os.path.join(output_dir, make_unique_name())
        tasks.append((url, filepath))

    newly_used_urls = []
    hash_lock = threading.Lock()
    url_lock = threading.Lock()

    def download_and_track(url, filepath):
        success = download_one(url, filepath, used_hashes, hash_lock)
        if success:
            with url_lock:
                newly_used_urls.append(url)
        return success

    # Download song song (8 threads) — submit tat ca, dung khi du count
    with ThreadPoolExecutor(max_workers=8) as executor:
        futures = []
        for task in tasks:
            futures.append(executor.submit(download_and_track, task[0], task[1]))

        for future in as_completed(futures):
            success = future.result()
            if success:
                downloaded += 1
                print_progress(downloaded, total)
            if downloaded >= count:
                break

    # Luu URL + hash moi vao file
    if newly_used_urls:
        try:
            with open(used_file, 'a', encoding='utf-8') as f:
                for u in newly_used_urls:
                    f.write(u + '\n')
            logger.info(f"Saved {len(newly_used_urls)} new URLs to cache")
        except Exception as e:
            logger.error(f"Failed to save URLs: {e}")

    # Ghi lai file hash (rewrite full, deduplicated)
    try:
        with open(hash_file, 'w', encoding='utf-8') as f:
            for h in sorted(used_hashes):
                f.write(h + '\n')
        logger.info(f"Saved {len(used_hashes)} total hashes to cache")
    except Exception as e:
        logger.error(f"Failed to save hashes: {e}")

    final_count = min(downloaded, count)
    print_progress(final_count, total)
    logger.info(f"=== Job done: {final_count}/{total} images saved to '{output_dir}' ===")


if __name__ == '__main__':
    main()
