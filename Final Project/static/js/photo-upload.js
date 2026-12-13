// Sends the (already shrunk) photo to our server, which saves it in Firebase
// Storage and answers with a permanent link. Resolves with that link.
if (window.PHOTO_STORAGE) {
  window.uploadReportPhoto = (file, onProgress) => new Promise((done, fail) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/photo");
    xhr.setRequestHeader("Content-Type", "image/jpeg");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round(100 * e.loaded / e.total));
    xhr.onerror = () => fail(new Error("network"));
    xhr.onload = () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      xhr.status === 200 && body.url ? done(body.url) : fail(new Error(body.error || `HTTP ${xhr.status}`));
    };
    xhr.send(file);
  });
}
