(() => {
  function loadImage(dataUrl) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("The webpage screenshot could not be read."));
      image.src = dataUrl;
    });
  }

  function shapePath(selection, scaleX, scaleY) {
    if (selection.shape === "rectangle") {
      const left = Math.min(selection.start.x, selection.end.x) * scaleX;
      const top = Math.min(selection.start.y, selection.end.y) * scaleY;
      const right = Math.max(selection.start.x, selection.end.x) * scaleX;
      const bottom = Math.max(selection.start.y, selection.end.y) * scaleY;
      return {
        bounds: { left, top, right, bottom },
        draw(context, offsetX, offsetY) {
          context.rect(left - offsetX, top - offsetY, right - left, bottom - top);
        }
      };
    }

    if (selection.shape === "circle") {
      const center = { x: selection.center.x * scaleX, y: selection.center.y * scaleY };
      const radius = selection.radius;
      return {
        bounds: {
          left: (selection.center.x - radius) * scaleX,
          top: (selection.center.y - radius) * scaleY,
          right: (selection.center.x + radius) * scaleX,
          bottom: (selection.center.y + radius) * scaleY
        },
        draw(context, offsetX, offsetY) {
          context.ellipse(
            center.x - offsetX,
            center.y - offsetY,
            radius * scaleX,
            radius * scaleY,
            0,
            0,
            Math.PI * 2
          );
        }
      };
    }

    const points = selection.points.map((point) => ({
      x: point.x * scaleX,
      y: point.y * scaleY
    }));
    return {
      bounds: {
        left: Math.min(...points.map((point) => point.x)),
        top: Math.min(...points.map((point) => point.y)),
        right: Math.max(...points.map((point) => point.x)),
        bottom: Math.max(...points.map((point) => point.y))
      },
      draw(context, offsetX, offsetY) {
        context.moveTo(points[0].x - offsetX, points[0].y - offsetY);
        for (const point of points.slice(1)) {
          context.lineTo(point.x - offsetX, point.y - offsetY);
        }
        context.closePath();
      }
    };
  }

  async function crop(dataUrl, selection, viewportWidth, viewportHeight) {
    if (!viewportWidth || !viewportHeight) {
      throw new Error("The webpage viewport has invalid dimensions.");
    }
    const image = await loadImage(dataUrl);
    const scaleX = image.naturalWidth / viewportWidth;
    const scaleY = image.naturalHeight / viewportHeight;
    const path = shapePath(selection, scaleX, scaleY);
    const left = Math.max(0, Math.floor(path.bounds.left));
    const top = Math.max(0, Math.floor(path.bounds.top));
    const right = Math.min(image.naturalWidth, Math.ceil(path.bounds.right));
    const bottom = Math.min(image.naturalHeight, Math.ceil(path.bounds.bottom));
    const width = right - left;
    const height = bottom - top;
    if (width < 2 || height < 2) {
      throw new Error("The selected area is too small to save.");
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Image processing is unavailable in this browser.");
    }
    context.beginPath();
    path.draw(context, left, top);
    context.clip();
    context.drawImage(image, left, top, width, height, 0, 0, width, height);

    try {
      return canvas.toDataURL("image/png");
    } catch {
      throw new Error("The selected image could not be exported.");
    }
  }

  self.SnapTrayImageProcessor = { crop };
})();
