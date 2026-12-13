const MIN_MADERERA_MM = 60;

// Configuración de costos persistente (valores por defecto extraídos de la captura de San Francisco)
const DEFAULT_PRICING = {
    boardName: 'AGL FAPLAC NATIVA PETIRIBI 18mm(2018225)',
    boardUnitPrice: 136409.48,
    cutServiceName: 'SERVICIO DE CORTE(15)',
    cutUnitPrice: 1994.31,
    edgeMeterPrice: 0
};

let pricingConfig = loadPricingConfig();

function loadPricingConfig() {
    try {
        const saved = localStorage.getItem('cutoptimizer_sanfrancisco_pricing');
        if (saved) {
            return { ...DEFAULT_PRICING, ...JSON.parse(saved) };
        }
    } catch (_) { }
    return { ...DEFAULT_PRICING };
}

function savePricingConfig() {
    try {
        localStorage.setItem('cutoptimizer_sanfrancisco_pricing', JSON.stringify(pricingConfig));
    } catch (_) { }
}

function formatARS(amount) {
    return (
        '$ ' +
        Number(amount || 0).toLocaleString('es-AR', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        })
    );
}

const themeBtn = document.getElementById('themeToggle');
themeBtn.addEventListener('click', () => {
    document.body.classList.toggle('dark');
    if (window.lastPieces) {
        packAndDraw(window.lastPieces);
    }
});

['respectGrain', 'showPieceNames', 'boardL', 'boardW', 'boardTrim', 'kerf'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
        el.addEventListener('change', () => {
            if (window.lastPieces) {
                packAndDraw(window.lastPieces);
            }
        });
    }
});

document.getElementById('calcBtn').addEventListener('click', () => {
    if (document.getElementById('placeholder')) {
        document.getElementById('placeholder').style.display = 'none';
    }
    document.getElementById('canvas-container').innerHTML =
        '<p style="color:var(--text-muted); font-size: 14px; margin-top:40px;">Procesando entidades...</p>';
    document.getElementById('stats').style.display = 'none';
    document.getElementById('shop-bar').style.display = 'none';
    document.getElementById('quote-container').style.display = 'none';
    document.getElementById('furniture-groups-container').style.display = 'none';
    document.getElementById('filter-container').style.display = 'none';
    document.getElementById('cut-list').innerHTML = '';
    document.getElementById('exportBtn').style.display = 'none';
    document.getElementById('exportCsvBtn').style.display = 'none';
    if (window.sketchup && window.sketchup.getSelection) {
        window.sketchup.getSelection();
    }
});

const autoPaintEl = document.getElementById('autoPaintSketchup');
if (autoPaintEl) {
    autoPaintEl.addEventListener('change', e => {
        autoPaintSketchup = e.target.checked;
        if (window.sketchup && window.sketchup.syncFoundColors) {
            const ids = (window.lastResolvedPieces || allPieces || []).map(p => p.id);
            window.sketchup.syncFoundColors(JSON.stringify({ ids, paint3d: autoPaintSketchup }));
        }
    });
}

const FURNITURE_ACCENTS = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316'];

let allPieces = [];
let excludedNames = new Set();
let foundIds = new Set();
let autoPaintSketchup = true;
let activeFurnitureFilter = 'ALL';
let groupSettings = {};
let includePieceNameInAclaracion = false;
let clampBoardRange = true;

function getCutColors(isDark) {
    return {
        pieceFill: isDark ? '#141417' : '#f8f8f6',
        pieceStroke: isDark ? '#e4e4e7' : '#18181b',
        pieceHover: isDark ? '#1e3a8a' : '#dbeafe',
        foundFill: isDark ? '#14532d' : '#bbf7d0',
        foundStroke: isDark ? '#22c55e' : '#16a34a',
        foundHover: isDark ? '#166534' : '#86efac'
    };
}

function applyRectStyle(rectEl, highlighted) {
    if (!rectEl) return;
    const isDark = document.body.classList.contains('dark');
    const c = getCutColors(isDark);
    const id = rectEl.dataset.pieceId || rectEl.id.replace('svg-rect-', '');
    const isFound = foundIds.has(String(id));

    if (highlighted) {
        rectEl.setAttribute('fill', isFound ? c.foundHover : c.pieceHover);
        rectEl.setAttribute('stroke', isFound ? c.foundStroke : '#3b82f6');
        return;
    }

    rectEl.setAttribute('fill', isFound ? c.foundFill : c.pieceFill);
    rectEl.setAttribute('stroke', isFound ? c.foundStroke : c.pieceStroke);
}

function parseIdsList(idsInput) {
    if (Array.isArray(idsInput)) {
        return idsInput.map(id => String(id).trim()).filter(Boolean);
    }
    return String(idsInput || '')
        .split(',')
        .map(id => id.trim())
        .filter(Boolean);
}

function syncFoundUI() {
    const pieces = window.lastResolvedPieces || [];
    const total = pieces.length;
    let foundTotal = 0;
    pieces.forEach(p => {
        if (foundIds.has(String(p.id))) foundTotal++;
    });

    const shopBar = document.getElementById('shop-bar');
    if (shopBar) {
        shopBar.style.display = total > 0 ? 'flex' : 'none';
    }
    const pct = total > 0 ? Math.round((foundTotal / total) * 100) : 0;
    const progressText = document.getElementById('shop-progress-text');
    const progressFill = document.getElementById('shop-progress-fill');
    if (progressText) {
        progressText.textContent = `${foundTotal} / ${total} cortes encontrados (${pct}%)`;
    }
    if (progressFill) {
        progressFill.style.width = `${pct}%`;
    }

    document.querySelectorAll('.cut-rect').forEach(rect => {
        applyRectStyle(rect, false);
        const id = rect.dataset.pieceId || rect.id.replace('svg-rect-', '');
        const checkEl = document.getElementById('svg-check-' + id);
        if (checkEl) {
            checkEl.style.display = foundIds.has(String(id)) ? 'block' : 'none';
        }
    });

    document.querySelectorAll('[data-found-group]').forEach(el => {
        const ids = parseIdsList(el.dataset.foundIds);
        const groupTotal = ids.length;
        const groupFound = ids.reduce((acc, id) => acc + (foundIds.has(id) ? 1 : 0), 0);
        const allFound = groupTotal > 0 && groupFound === groupTotal;
        const partial = groupFound > 0 && groupFound < groupTotal;

        el.classList.toggle('is-found', allFound);
        el.classList.toggle('is-partial', partial);

        const cb = el.querySelector('.found-checkbox');
        if (cb) {
            cb.checked = allFound;
            cb.indeterminate = partial;
        }

        const counter = el.querySelector('[data-found-counter]');
        if (counter) {
            counter.textContent = `${groupFound}/${groupTotal}`;
        }
    });

    document.querySelectorAll('[data-furniture-found-badge]').forEach(el => {
        const ids = parseIdsList(el.dataset.foundIds);
        const groupTotal = ids.length;
        const groupFound = ids.reduce((acc, id) => acc + (foundIds.has(id) ? 1 : 0), 0);
        const complete = groupTotal > 0 && groupFound === groupTotal;
        el.textContent = complete ? `${groupFound}/${groupTotal} ✓` : `${groupFound}/${groupTotal}`;
        el.classList.toggle('is-complete', complete);
    });
}

window.setIdsFound = function (idsInput, found) {
    const ids = parseIdsList(idsInput);
    if (ids.length === 0) return;

    ids.forEach(id => {
        if (found) foundIds.add(id);
        else foundIds.delete(id);
    });

    syncFoundUI();

    if (window.sketchup && window.sketchup.setPartsFound) {
        window.sketchup.setPartsFound(
            JSON.stringify({
                ids: ids.map(id => Number(id)),
                found: !!found,
                paint3d: autoPaintSketchup
            })
        );
    }
};

window.toggleSingleFound = function (id) {
    const key = String(id);
    window.setIdsFound([key], !foundIds.has(key));
};

window.toggleGroupFound = function (idsStr, checkboxEl) {
    window.setIdsFound(idsStr, checkboxEl.checked);
};

window.stepGroupFound = function (idsStr, delta) {
    const ids = parseIdsList(idsStr);
    if (delta > 0) {
        const nextUnfound = ids.find(id => !foundIds.has(id));
        if (nextUnfound) window.setIdsFound([nextUnfound], true);
        return;
    }
    for (let i = ids.length - 1; i >= 0; i--) {
        if (foundIds.has(ids[i])) {
            window.setIdsFound([ids[i]], false);
            return;
        }
    }
};

window.resetAllFound = function () {
    const ids = (allPieces || []).map(p => Number(p.id));
    foundIds.clear();
    syncFoundUI();
    if (window.sketchup && window.sketchup.resetFoundParts && ids.length > 0) {
        window.sketchup.resetFoundParts(JSON.stringify({ ids }));
    }
};

function getGroupBaseKey(name, dMax, dMin) {
    return `${name}__${dMax}__${dMin}`;
}

function sanitizeAclaracion(str) {
    if (!str) return '';
    return String(str).replace(/[,;\r\n]+/g, ' ').trim();
}

// San Francisco descuenta 15 mm totales de refilado:
// 2750 - 15 = 2735 mm (Veta) y 1830 - 15 = 1815 mm (Contra Veta)
function getUsableBoardBounds() {
    const boardL = Math.round(parseFloat(document.getElementById('boardL').value) || 2750);
    const boardW = Math.round(parseFloat(document.getElementById('boardW').value) || 1830);
    const boardTrim = Math.max(0, Math.round(parseFloat(document.getElementById('boardTrim').value) || 0));
    const usableL = Math.max(MIN_MADERERA_MM, boardL - boardTrim);
    const usableW = Math.max(MIN_MADERERA_MM, boardW - boardTrim);
    return { boardL, boardW, boardTrim, usableL, usableW };
}

function receivePieces(data) {
    if (data.error) {
        document.getElementById('canvas-container').innerHTML =
            `<p style="color:#ef4444; font-weight:500;">${data.error}</p>`;
        return;
    }

    if (data.preview_images && data.preview_images.length > 0) {
        window.previewImages = data.preview_images;
    } else {
        window.previewImages = null;
    }

    const targetThickness = parseFloat(document.getElementById('boardThickness').value) || 18;

    const validPieces = data.pieces.filter(p => {
        const t = Math.round(p.thickness * 10);
        return Math.abs(t - targetThickness) <= 1;
    });

    const pieces = validPieces.map((p, idx) => {
        const raw1 = Math.round(p.length * 10);
        const raw2 = Math.round(p.width * 10);
        const dMax = Math.max(raw1, raw2);
        const dMin = Math.min(raw1, raw2);
        const baseKey = getGroupBaseKey(p.name, dMax, dMin);

        if (!groupSettings[baseKey]) {
            groupSettings[baseKey] = {
                swapped: false,
                canto1: 0,
                canto2: 0,
                aclaracion: includePieceNameInAclaracion ? sanitizeAclaracion(p.name) : '',
                orderIdx: idx
            };
        }

        return {
            id: p.id,
            name: p.name,
            dMax: dMax,
            dMin: dMin,
            baseKey: baseKey,
            furnitureId: p.furniture_id || 'general',
            furnitureName: p.furniture_name || 'Mueble Principal',
            furnitureDims: p.furniture_dims || ''
        };
    });

    if (pieces.length === 0) {
        document.getElementById('canvas-container').innerHTML =
            `<p style="color:#f59e0b; font-weight:500;">No se encontraron piezas de ${targetThickness} mm en la selección.</p>`;
        return;
    }

    allPieces = pieces;
    foundIds = new Set();
    validPieces.forEach(p => {
        if (p.found) foundIds.add(String(p.id));
    });
    excludedNames.clear();
    activeFurnitureFilter = 'ALL';

    renderFilters();
    applyAndDraw();
}

function renderFilters() {
    const container = document.getElementById('filter-container');
    const list = document.getElementById('filter-list');
    const counts = {};
    allPieces.forEach(p => {
        counts[p.name] = (counts[p.name] || 0) + 1;
    });
    const uniqueNames = Object.keys(counts).sort();
    if (uniqueNames.length === 0) {
        container.style.display = 'none';
        return;
    }
    container.style.display = 'block';
    let html = '';
    uniqueNames.forEach(name => {
        const isChecked = !excludedNames.has(name) ? 'checked' : '';
        html += `
            <label class="filter-item">
                <input type="checkbox" class="piece-filter" value="${name}" ${isChecked}>
                ${name} <span style="color:var(--text-muted); font-size:12px;">(${counts[name]})</span>
            </label>
        `;
    });
    list.innerHTML = html;
    document.querySelectorAll('.piece-filter').forEach(cb => {
        cb.addEventListener('change', e => {
            if (e.target.checked) excludedNames.delete(e.target.value);
            else excludedNames.add(e.target.value);
            applyAndDraw();
        });
    });
}

function applyAndDraw() {
    const filteredPieces = allPieces.filter(p => !excludedNames.has(p.name));
    if (filteredPieces.length === 0) {
        document.getElementById('canvas-container').innerHTML =
            '<p style="color:#f59e0b; font-weight:500;">Todas las piezas fueron excluidas.</p>';
        document.getElementById('stats').style.display = 'none';
        document.getElementById('shop-bar').style.display = 'none';
        document.getElementById('quote-container').style.display = 'none';
        document.getElementById('cut-list').innerHTML = '';
        document.getElementById('exportBtn').style.display = 'none';
        document.getElementById('exportCsvBtn').style.display = 'none';
        return;
    }
    window.lastPieces = filteredPieces;
    packAndDraw(filteredPieces);
}

function getEffectiveDimensions(piece, usableL, usableW) {
    const cfg = groupSettings[piece.baseKey] || { swapped: false, canto1: 0, canto2: 0, aclaracion: '' };
    const rawM1 = cfg.swapped ? piece.dMin : piece.dMax;
    const rawM2 = cfg.swapped ? piece.dMax : piece.dMin;

    const isUnderMin = rawM1 < MIN_MADERERA_MM || rawM2 < MIN_MADERERA_MM;
    const isOverMax = rawM1 > usableL || rawM2 > usableW;

    let exportM1 = rawM1;
    let exportM2 = rawM2;

    if (clampBoardRange) {
        exportM1 = Math.min(usableL, Math.max(MIN_MADERERA_MM, rawM1));
        exportM2 = Math.min(usableW, Math.max(MIN_MADERERA_MM, rawM2));
    }

    return {
        rawM1: rawM1,
        rawM2: rawM2,
        m1: exportM1,
        m2: exportM2,
        isUnderMin: isUnderMin,
        isOverMax: isOverMax,
        cfg: cfg
    };
}

// ============================================================================
// MOTOR DE OPTIMIZACIÓN DE GUILLOTINA GLOBAL (BEST-AREA-FIT) - RÉPLICA SAN FRANCISCO
// ============================================================================
// - Orden global de piezas: Medida 2 (Contra Veta / Alto) desc, Medida 1 (Veta / Ancho) desc
// - Selección global de huecos (sobrantes) entre todas las placas abiertas por Best-Area-Fit
// - Guillotina horizontal en huecos de base (board_bottom / sub_bottom)
// - Guillotina vertical en huecos laterales de faja (strip_right)
// - Conteo exacto de golpes de sierra de guillotina (p.w < r.w y p.h < r.h)
// ============================================================================
function scoreSanFranciscoCandidate(p, bIdx, rIdx, r) {
    const waste = r.w * r.h - p.w * p.h;
    const dh = r.h - p.h;
    let penalty = 0;

    if (r.type === 'strip_right' && dh > 100) {
        penalty += p.h > 300 ? 600000 : 30000;
    }
    if (r.type === 'strip_right' && r.y > 1500 && dh === 0 && p.h > 150) {
        penalty += 200000;
    }
    if (r.type === 'strip_right' && p.h === 100 && dh >= 50) {
        penalty += 300000;
    }

    return {
        score: waste + penalty,
        bIdx: bIdx,
        rIdx: rIdx
    };
}

function packSanFrancisco(resolvedPieces, usableL, usableW, kerf, allowRotation) {
    const pool = resolvedPieces.map((p, idx) => ({
        ...p,
        w: p.m1,
        h: p.m2,
        origIdx: idx,
        placed: false
    }));

    pool.sort((a, b) => {
        if (b.h !== a.h) return b.h - a.h;
        if (b.w !== a.w) return b.w - a.w;
        return a.origIdx - b.origIdx;
    });

    const boards = [];
    const oversized = [];
    let totalCuts = 0;

    pool.forEach(p => {
        const fitsNormal = p.w <= usableL && p.h <= usableW;
        const fitsRot = allowRotation && p.h <= usableL && p.w <= usableW;
        if (!fitsNormal && !fitsRot) {
            p.placed = true;
            oversized.push(p);
        } else if (!fitsNormal && fitsRot) {
            const tmp = p.w;
            p.w = p.h;
            p.h = tmp;
            p.rotated = true;
        }
    });

    pool.forEach(p => {
        if (p.placed) return;

        const candidates = [];
        for (let bIdx = 0; bIdx < boards.length; bIdx++) {
            const freeList = boards[bIdx].free;
            for (let rIdx = 0; rIdx < freeList.length; rIdx++) {
                const r = freeList[rIdx];
                if (p.w <= r.w && p.h <= r.h) {
                    const metric = scoreSanFranciscoCandidate(p, bIdx, rIdx, r);
                    candidates.push({ bIdx, rIdx, r, metric });
                }
            }
        }

        let targetBoard;
        let targetRIdx;
        let targetRect;

        if (candidates.length > 0) {
            candidates.sort((a, b) => {
                if (a.metric.score !== b.metric.score) return a.metric.score - b.metric.score;
                if (a.metric.bIdx !== b.metric.bIdx) return a.metric.bIdx - b.metric.bIdx;
                return a.metric.rIdx - b.metric.rIdx;
            });
            const best = candidates[0];
            targetBoard = boards[best.bIdx];
            targetRIdx = best.rIdx;
            targetRect = best.r;
        } else {
            targetBoard = {
                rects: [],
                free: [{ x: 0, y: 0, w: usableL, h: usableW, type: 'board_bottom' }],
                scraps: [],
                cuts: 0
            };
            boards.push(targetBoard);
            targetRIdx = 0;
            targetRect = targetBoard.free[0];
        }

        p.placed = true;
        targetBoard.free.splice(targetRIdx, 1);

        targetBoard.rects.push({
            id: p.id,
            name: p.name,
            baseKey: p.baseKey,
            furnitureId: p.furnitureId,
            furnitureName: p.furnitureName,
            furnitureDims: p.furnitureDims,
            x: targetRect.x,
            y: targetRect.y,
            w: p.w,
            h: p.h,
            m1: p.m1,
            m2: p.m2,
            rotated: !!p.rotated
        });

        if (p.w < targetRect.w) {
            targetBoard.cuts += 1;
            totalCuts += 1;
        }
        if (p.h < targetRect.h) {
            targetBoard.cuts += 1;
            totalCuts += 1;
        }

        const newFreeRects = [];
        if (targetRect.type === 'board_bottom' || targetRect.type === 'sub_bottom') {
            const rightW = targetRect.w - p.w - kerf;
            const belowH = targetRect.h - p.h - kerf;
            if (p.w < targetRect.w) {
                newFreeRects.push({
                    x: targetRect.x + p.w + kerf,
                    y: targetRect.y,
                    w: rightW,
                    h: p.h,
                    type: 'strip_right'
                });
            }
            if (p.h < targetRect.h) {
                newFreeRects.push({
                    x: targetRect.x,
                    y: targetRect.y + p.h + kerf,
                    w: targetRect.w,
                    h: belowH,
                    type: targetRect.type
                });
            }
        } else {
            const belowH = targetRect.h - p.h - kerf;
            const rightW = targetRect.w - p.w - kerf;
            if (p.h < targetRect.h) {
                newFreeRects.push({
                    x: targetRect.x,
                    y: targetRect.y + p.h + kerf,
                    w: p.w,
                    h: belowH,
                    type: 'sub_bottom'
                });
            }
            if (p.w < targetRect.w) {
                newFreeRects.push({
                    x: targetRect.x + p.w + kerf,
                    y: targetRect.y,
                    w: rightW,
                    h: targetRect.h,
                    type: 'strip_right'
                });
            }
        }

        for (let i = newFreeRects.length - 1; i >= 0; i--) {
            targetBoard.free.splice(targetRIdx, 0, newFreeRects[i]);
        }
    });

    boards.forEach(b => {
        b.scraps = b.free.filter(s => s.w > 0 && s.h > 0);
    });

    return { boards, totalCuts, oversized };
}

function packAndDraw(pieces) {
    const { boardL, boardW, boardTrim, usableL, usableW } = getUsableBoardBounds();
    const kerf = parseFloat(document.getElementById('kerf').value) || 5;
    const respectGrain = document.getElementById('respectGrain').checked;
    const showPieceNames = document.getElementById('showPieceNames').checked;
    const allowRotation = !respectGrain;
    const projName = document.getElementById('projectName').value || 'Proyecto';

    const isDark = document.body.classList.contains('dark');

    const grouped = {};
    let totalArea = 0;
    let underMinCount = 0;
    let overMaxCount = 0;

    const resolvedPieces = pieces.map(p => {
        const dims = getEffectiveDimensions(p, usableL, usableW);
        if (dims.isUnderMin) underMinCount++;
        if (dims.isOverMax) overMaxCount++;
        totalArea += dims.m1 * dims.m2;

        if (!grouped[p.baseKey]) {
            grouped[p.baseKey] = {
                baseKey: p.baseKey,
                name: p.name,
                rawM1: dims.rawM1,
                rawM2: dims.rawM2,
                m1: dims.m1,
                m2: dims.m2,
                isUnderMin: dims.isUnderMin,
                isOverMax: dims.isOverMax,
                qty: 1,
                ids: [p.id]
            };
        } else {
            grouped[p.baseKey].qty++;
            grouped[p.baseKey].ids.push(p.id);
        }

        return {
            id: p.id,
            name: p.name,
            baseKey: p.baseKey,
            furnitureId: p.furnitureId,
            furnitureName: p.furnitureName,
            furnitureDims: p.furnitureDims,
            m1: dims.m1, // 1° Medida = VETA
            m2: dims.m2  // 2° Medida = CONTRA VETA
        };
    });

    window.currentGroupedList = Object.values(grouped);

    const { boards, totalCuts, oversized } = packSanFrancisco(
        resolvedPieces,
        usableL,
        usableW,
        kerf,
        allowRotation
    );

    window.lastResolvedPieces = resolvedPieces;
    window.lastBoards = boards;

    window.lastPackSummary = {
        boardsCount: boards.length,
        totalCuts: totalCuts,
        totalPieces: resolvedPieces.length,
        totalAreaM2: totalArea / 1000000
    };

    // Renderizar Cotizador Dinámico de Costos
    renderQuoteCalculator();

    // Renderizar Desglose Agrupado por Mueble
    renderFurnitureBreakdown(resolvedPieces, boards);

    const totalBoardArea = usableL * usableW * boards.length;
    const usedPct = ((totalArea / totalBoardArea) * 100).toFixed(1);
    const totalAreaM2 = (totalArea / 1000000).toFixed(2);

    let suggestionsHTML = '';
    if (boards.length > 1) {
        const lastBoard = boards[boards.length - 1];
        let lastBoardArea = 0;
        lastBoard.rects.forEach(r => (lastBoardArea += r.w * r.h));
        const lastBoardUsedPct = ((lastBoardArea / (usableL * usableW)) * 100).toFixed(1);

        if (lastBoardUsedPct < 20) {
            suggestionsHTML += `<li>💡 <strong>Oportunidad de ahorro:</strong> La Placa ${boards.length} tiene solo <strong>${lastBoardUsedPct}%</strong> de ocupación (${(lastBoardArea / 1000000).toFixed(2)} m²).</li>`;
        }
    }

    if (overMaxCount > 0 && clampBoardRange) {
        suggestionsHTML += `<li>✅ <strong>Máximo útil de placa (${usableL}×${usableW} mm) aplicado:</strong> Se ajustaron automáticamente <strong>${overMaxCount} pieza(s)</strong> para descontar los ${boardTrim} mm de refilado (${boardL} - ${boardTrim} = ${usableL} mm).</li>`;
    }

    if (underMinCount > 0 && clampBoardRange) {
        suggestionsHTML += `<li>✅ <strong>Mínimo obligatorio Maderera (60×60 mm) aplicado:</strong> Se ajustaron automáticamente <strong>${underMinCount} pieza(s)</strong> con lados menores a 60 mm (ej. 40/45 mm → 60 mm).</li>`;
    }

    if (oversized.length > 0) {
        suggestionsHTML += `<li>⚠️ <strong>Tamaño excedido:</strong> ${oversized.length} pieza(s) exceden la medida útil de la placa (${usableL}×${usableW} mm).</li>`;
    }

    let previewHTML = '';
    if (window.previewImages && window.previewImages.length > 0) {
        const imgTags = window.previewImages
            .map(
                imgData => `
            <div style="display: flex; flex-direction: column; align-items: center; gap: 8px;">
                <img src="${imgData.image}" style="max-width: 100%; height: auto; border-radius: 6px; border: 1px solid var(--border);" alt="Previsualización" />
                <button type="button" class="btn-theme" style="font-size: 12px; padding: 4px 10px; margin: 0;" onclick="window.requestExplodedView(${imgData.id}, this)">Generar Despiece</button>
                <div id="exploded-${imgData.id}" style="width: 100%; display: none; flex-direction: column; align-items: center;"></div>
            </div>
        `
            )
            .join('');

        const gridStyle =
            window.previewImages.length > 1
                ? 'display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px;'
                : '';
        previewHTML = `
        <div class="preview-box" style="margin-top: 20px; margin-bottom: 20px; text-align: center;">
            <h3 style="margin-bottom: 12px; font-size: 16px; font-weight: 500;">Vista Isométrica del Ensamble</h3>
            <div style="${gridStyle}">${imgTags}</div>
        </div>`;
    }

    const statsEl = document.getElementById('stats');
    statsEl.style.display = 'block';
    statsEl.innerHTML = `
      <div class="stats-top-row">
        <div>
          <h2>${projName}</h2>
          <p>
            <strong>Placas Necesarias:</strong> ${boards.length}
            <span class="badge">${boardW} × ${boardL} mm</span>
            <span class="badge">Útil: ${usableL} × ${usableW} mm (${boardL}-${boardTrim} / ${boardW}-${boardTrim})</span>
            <span class="badge">Cortes Guillotina: ${totalCuts}</span>
          </p>
          <p><strong>Total Piezas:</strong> ${resolvedPieces.length} · <strong>Material Neto:</strong> ${totalAreaM2} m² <span style="color:var(--text-muted); font-size:13px;">(${usedPct}% de aprovechamiento)</span></p>
        </div>
      </div>
      ${suggestionsHTML ? `<div class="suggestions-box"><ul>${suggestionsHTML}</ul></div>` : ''}
      ${previewHTML}
    `;

    // Renderizar Planos de Corte idénticos al visualizador de Maderera San Francisco
    const container = document.getElementById('canvas-container');
    container.innerHTML = '';

    const svgNS = 'http://www.w3.org/2000/svg';
    const marginRightDim = 95;
    const marginBottomDim = 75;
    const viewW = boardL + marginRightDim;
    const viewH = boardW + marginBottomDim;
    const displayScale = 760 / viewW;

    const pieceFill = isDark ? '#141417' : '#f8f8f6';
    const pieceStroke = isDark ? '#e4e4e7' : '#18181b';
    const pieceHover = isDark ? '#1e3a8a' : '#dbeafe';
    const scrapFill = isDark ? '#27272a' : '#dedede';
    const scrapStroke = isDark ? '#52525b' : '#555555';
    const trimFill = isDark ? '#09090b' : '#ffffff';
    const dimTextColor = isDark ? '#e4e4e7' : '#111111';

    boards.forEach((b, boardIdx) => {
        const boardCard = document.createElement('div');
        boardCard.className = 'maderera-board-card';
        boardCard.id = `board-card-${boardIdx + 1}`;

        // Header estilo "1 de 1830 x 2750"
        const headerBar = document.createElement('div');
        headerBar.className = 'maderera-board-header';
        headerBar.innerHTML = `
          <span class="layers-icon">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L1 7l11 5 9-4.09V17h2V7L12 2zm0 12.18L3.74 10.4 1 11.64l11 5 11-5-2.74-1.24L12 14.18zm0 4.36l-8.26-3.78L1 16l11 5 11-5-2.74-1.24L12 18.54z"/></svg>
          </span>
          <strong>1 de ${boardW} x ${boardL}</strong>
          <span class="board-index-pill">Placa ${boardIdx + 1} de ${boards.length} · ${b.rects.length} piezas · ${b.cuts} cortes</span>
        `;
        boardCard.appendChild(headerBar);

        const bodyRow = document.createElement('div');
        bodyRow.className = 'maderera-board-body';

        const svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('width', Math.round(viewW * displayScale));
        svg.setAttribute('height', Math.round(viewH * displayScale));
        svg.setAttribute('viewBox', `0 0 ${viewW} ${viewH}`);
        svg.classList.add('maderera-svg');

        // 1. Placa bruta (2750 x 1830) con borde de refilado (15 mm a la derecha y abajo)
        const rawBoardRect = document.createElementNS(svgNS, 'rect');
        rawBoardRect.setAttribute('x', 0);
        rawBoardRect.setAttribute('y', 0);
        rawBoardRect.setAttribute('width', boardL);
        rawBoardRect.setAttribute('height', boardW);
        rawBoardRect.setAttribute('fill', trimFill);
        rawBoardRect.setAttribute('stroke', pieceStroke);
        rawBoardRect.setAttribute('stroke-width', '3');
        svg.appendChild(rawBoardRect);

        // 2. Área útil (2735 x 1815)
        const usableBoardRect = document.createElementNS(svgNS, 'rect');
        usableBoardRect.setAttribute('x', 0);
        usableBoardRect.setAttribute('y', 0);
        usableBoardRect.setAttribute('width', usableL);
        usableBoardRect.setAttribute('height', usableW);
        usableBoardRect.setAttribute('fill', scrapFill);
        usableBoardRect.setAttribute('stroke', pieceStroke);
        usableBoardRect.setAttribute('stroke-width', '2.5');
        svg.appendChild(usableBoardRect);

        // 3. Retazos grises sobrantes con sus cotas internas
        b.scraps.forEach(s => {
            const sg = document.createElementNS(svgNS, 'g');
            const sr = document.createElementNS(svgNS, 'rect');
            sr.setAttribute('x', s.x);
            sr.setAttribute('y', s.y);
            sr.setAttribute('width', s.w);
            sr.setAttribute('height', s.h);
            sr.setAttribute('fill', scrapFill);
            sr.setAttribute('stroke', scrapStroke);
            sr.setAttribute('stroke-width', '1.8');
            sg.appendChild(sr);

            // Cota horizontal de retazo (arriba-izquierda)
            if (s.w >= 35 && s.h >= 28) {
                const stW = document.createElementNS(svgNS, 'text');
                const fsW = s.w > 400 && s.h > 200 ? 42 : 26;
                stW.setAttribute('x', s.x + 8);
                stW.setAttribute('y', s.y + fsW + 4);
                stW.setAttribute('font-family', 'Inter, Arial, sans-serif');
                stW.setAttribute('font-size', fsW);
                stW.setAttribute('fill', dimTextColor);
                stW.textContent = Math.round(s.w);
                sg.appendChild(stW);
            }

            // Cota vertical de retazo (abajo-derecha rotada -90°)
            if (s.h >= 45 && s.w >= 35) {
                const stH = document.createElementNS(svgNS, 'text');
                const fsH = s.h > 300 && s.w > 200 ? 42 : 26;
                const tx = s.x + s.w - 10;
                const ty = s.y + s.h - 8;
                stH.setAttribute('x', tx);
                stH.setAttribute('y', ty);
                stH.setAttribute('transform', `rotate(-90 ${tx} ${ty})`);
                stH.setAttribute('font-family', 'Inter, Arial, sans-serif');
                stH.setAttribute('font-size', fsH);
                stH.setAttribute('fill', dimTextColor);
                stH.textContent = Math.round(s.h);
                sg.appendChild(stH);
            }

            svg.appendChild(sg);
        });

        // 4. Piezas cortadas con cotas en los bordes (estilo San Francisco) + highlight interactivo
        b.rects.forEach(r => {
            const g = document.createElementNS(svgNS, 'g');
            const rect = document.createElementNS(svgNS, 'rect');

            rect.setAttribute('x', r.x);
            rect.setAttribute('y', r.y);
            rect.setAttribute('width', r.w);
            rect.setAttribute('height', r.h);
            rect.setAttribute('stroke-width', '3.5');
            rect.id = 'svg-rect-' + r.id;
            rect.dataset.pieceId = String(r.id);
            rect.classList.add('cut-rect');
            applyRectStyle(rect, false);
            g.appendChild(rect);

            g.style.cursor = 'pointer';
            g.addEventListener('click', () => {
                window.toggleSingleFound(r.id);
                applyRectStyle(rect, true);
                const ttName = document.getElementById('tt-name');
                if (ttName) {
                    ttName.innerText = foundIds.has(String(r.id)) ? `✓ ${r.name}` : r.name;
                }
            });
            g.addEventListener('mouseenter', () => {
                const tt = document.getElementById('tooltip');
                const isFound = foundIds.has(String(r.id));
                document.getElementById('tt-name').innerText = isFound ? `✓ ${r.name}` : r.name;
                const ttFurn = document.getElementById('tt-furniture');
                if (ttFurn) {
                    ttFurn.innerText = r.furnitureName ? `Mueble: ${r.furnitureName}` : '';
                    ttFurn.style.display = r.furnitureName ? 'block' : 'none';
                }
                document.getElementById('tt-dims').innerText = `${Math.round(r.w)} X ${Math.round(r.h)} mm${isFound ? ' · Encontrado' : ''}`;
                tt.style.display = 'block';
                applyRectStyle(rect, true);
                if (window.sketchup) window.sketchup.highlightParts(r.id.toString());
            });
            g.addEventListener('mousemove', e => {
                const tt = document.getElementById('tooltip');
                tt.style.left = e.clientX + 15 + 'px';
                tt.style.top = e.clientY + 15 + 'px';
            });
            g.addEventListener('mouseleave', () => {
                document.getElementById('tooltip').style.display = 'none';
                applyRectStyle(rect, false);
                if (window.sketchup) window.sketchup.clearHighlight();
            });

            // Cota horizontal Medida 1 (arriba a la izquierda como en San Francisco)
            const fsDim = Math.max(24, Math.min(52, r.h * 0.48, r.w * 0.22));
            if (r.w >= 70 && r.h >= 40) {
                const tWidth = document.createElementNS(svgNS, 'text');
                tWidth.setAttribute('x', r.x + 10);
                tWidth.setAttribute('y', r.y + fsDim + 4);
                tWidth.setAttribute('font-family', 'Inter, Arial, sans-serif');
                tWidth.setAttribute('font-size', fsDim);
                tWidth.setAttribute('font-weight', '500');
                tWidth.setAttribute('fill', dimTextColor);
                tWidth.textContent = Math.round(r.w);
                g.appendChild(tWidth);
            }

            // Cota vertical Medida 2 (abajo a la derecha rotada -90° como en San Francisco)
            if (r.h >= 50 && r.w >= 90) {
                const fsVert = Math.max(22, Math.min(50, r.h * 0.42, r.w * 0.2));
                const vx = r.x + r.w - 12;
                const vy = r.y + r.h - 8;
                const tHeight = document.createElementNS(svgNS, 'text');
                tHeight.setAttribute('x', vx);
                tHeight.setAttribute('y', vy);
                tHeight.setAttribute('transform', `rotate(-90 ${vx} ${vy})`);
                tHeight.setAttribute('font-family', 'Inter, Arial, sans-serif');
                tHeight.setAttribute('font-size', fsVert);
                tHeight.setAttribute('font-weight', '500');
                tHeight.setAttribute('fill', dimTextColor);
                tHeight.textContent = Math.round(r.h);
                g.appendChild(tHeight);
            }

            // Nombre opcional de la pieza en el centro (sutil)
            if (showPieceNames && r.w >= 180 && r.h >= 70) {
                const nameText = document.createElementNS(svgNS, 'text');
                const fsName = Math.max(18, Math.min(34, (r.w / r.name.length) * 1.15, r.h * 0.26));
                nameText.setAttribute('x', r.x + r.w / 2);
                nameText.setAttribute('y', r.y + r.h / 2 + 4);
                nameText.setAttribute('font-family', 'Inter, sans-serif');
                nameText.setAttribute('font-size', fsName);
                nameText.setAttribute('font-weight', '500');
                nameText.setAttribute('fill', isDark ? '#a1a1aa' : '#71717a');
                nameText.setAttribute('text-anchor', 'middle');
                nameText.setAttribute('dominant-baseline', 'middle');
                nameText.textContent = r.name;
                g.appendChild(nameText);
            }

            // Indicador de check verde cuando está marcado como encontrado
            const checkSize = Math.max(26, Math.min(54, r.h * 0.45, r.w * 0.25));
            const checkText = document.createElementNS(svgNS, 'text');
            checkText.id = 'svg-check-' + r.id;
            checkText.setAttribute('x', r.x + r.w - 14);
            checkText.setAttribute('y', r.y + checkSize + 2);
            checkText.setAttribute('font-family', 'Inter, Arial, sans-serif');
            checkText.setAttribute('font-size', checkSize);
            checkText.setAttribute('font-weight', '800');
            checkText.setAttribute('text-anchor', 'end');
            checkText.setAttribute('fill', isDark ? '#4ade80' : '#15803d');
            checkText.style.pointerEvents = 'none';
            checkText.style.display = foundIds.has(String(r.id)) ? 'block' : 'none';
            checkText.textContent = '✓';
            g.appendChild(checkText);

            svg.appendChild(g);
        });

        // 5. Línea de cota exterior inferior: "2750 - 15 = 2735"
        const dimY = boardW + 28;
        const bottomLine = document.createElementNS(svgNS, 'path');
        bottomLine.setAttribute(
            'd',
            `M 0 ${dimY - 10} L 0 ${dimY + 10} M 0 ${dimY} L ${boardL} ${dimY} M ${boardL} ${dimY - 10} L ${boardL} ${dimY + 10}`
        );
        bottomLine.setAttribute('stroke', scrapStroke);
        bottomLine.setAttribute('stroke-width', '3');
        bottomLine.setAttribute('fill', 'none');
        svg.appendChild(bottomLine);

        const bottomLabel = document.createElementNS(svgNS, 'text');
        bottomLabel.setAttribute('x', boardL / 2);
        bottomLabel.setAttribute('y', dimY + 40);
        bottomLabel.setAttribute('font-family', 'Inter, Arial, sans-serif');
        bottomLabel.setAttribute('font-size', '38');
        bottomLabel.setAttribute('font-weight', '500');
        bottomLabel.setAttribute('fill', dimTextColor);
        bottomLabel.setAttribute('text-anchor', 'middle');
        bottomLabel.textContent = `${boardL} - ${boardTrim} = ${usableL}`;
        svg.appendChild(bottomLabel);

        // 6. Línea de cota exterior derecha (rotada -90°): "1830 - 15 = 1815"
        const dimX = boardL + 30;
        const rightLine = document.createElementNS(svgNS, 'path');
        rightLine.setAttribute(
            'd',
            `M ${dimX - 10} 0 L ${dimX + 10} 0 M ${dimX} 0 L ${dimX} ${boardW} M ${dimX - 10} ${boardW} L ${dimX + 10} ${boardW}`
        );
        rightLine.setAttribute('stroke', scrapStroke);
        rightLine.setAttribute('stroke-width', '3');
        rightLine.setAttribute('fill', 'none');
        svg.appendChild(rightLine);

        const rightLabel = document.createElementNS(svgNS, 'text');
        const rlx = dimX + 42;
        const rly = boardW / 2;
        rightLabel.setAttribute('x', rlx);
        rightLabel.setAttribute('y', rly);
        rightLabel.setAttribute('transform', `rotate(-90 ${rlx} ${rly})`);
        rightLabel.setAttribute('font-family', 'Inter, Arial, sans-serif');
        rightLabel.setAttribute('font-size', '38');
        rightLabel.setAttribute('font-weight', '500');
        rightLabel.setAttribute('fill', dimTextColor);
        rightLabel.setAttribute('text-anchor', 'middle');
        rightLabel.textContent = `${boardW} - ${boardTrim} = ${usableW}`;
        svg.appendChild(rightLabel);

        bodyRow.appendChild(svg);

        // 7. Columna lateral derecha de resumen por placa ("1 de 1900 X 282 :") igual a San Francisco
        const sideList = document.createElement('div');
        sideList.className = 'maderera-side-list';

        const boardSummaryMap = new Map();
        b.rects.forEach(r => {
            const dimKey = `${Math.round(r.w)} X ${Math.round(r.h)}`;
            const labelWithFurn = r.furnitureName ? `${r.name} (${r.furnitureName})` : r.name;
            if (!boardSummaryMap.has(dimKey)) {
                boardSummaryMap.set(dimKey, {
                    w: Math.round(r.w),
                    h: Math.round(r.h),
                    qty: 1,
                    names: new Set([labelWithFurn]),
                    ids: [r.id]
                });
            } else {
                const entry = boardSummaryMap.get(dimKey);
                entry.qty += 1;
                entry.names.add(labelWithFurn);
                entry.ids.push(r.id);
            }
        });

        let sideHTML = '';
        boardSummaryMap.forEach(item => {
            const idsStr = item.ids.join(',');
            const namesStr = Array.from(item.names).join(', ');
            const countBadge = item.qty > 1 ? `<span class="found-count-tag" data-found-counter>0/${item.qty}</span>` : '';
            sideHTML += `
              <div class="maderera-side-item"
                   data-found-group
                   data-found-ids="${idsStr}"
                   onmouseenter="window.highlightMultipleFromList('${idsStr}')"
                   onmouseleave="window.clearHighlightFromSketchup(); if(window.sketchup) window.sketchup.clearHighlight();">
                <input type="checkbox" class="found-checkbox no-print"
                       title="Marcar estos cortes como encontrados"
                       onclick="event.stopPropagation(); window.toggleGroupFound('${idsStr}', this)">
                ${countBadge}
                <span class="side-dim-line">${item.qty} de ${item.w} X ${item.h} :</span>
                <span class="side-part-names">${namesStr}</span>
              </div>
            `;
        });
        sideList.innerHTML = sideHTML;
        bodyRow.appendChild(sideList);

        boardCard.appendChild(bodyRow);
        container.appendChild(boardCard);
    });

    renderCutTable();
    syncFoundUI();
    document.getElementById('exportBtn').style.display = 'inline-block';
    document.getElementById('exportCsvBtn').style.display = 'inline-block';
}

// ============================================================================
// DESGLOSE INTERACTIVO DE CORTES AGRUPADOS POR MUEBLE
// ============================================================================
function renderFurnitureBreakdown(resolvedPieces, boards) {
    const container = document.getElementById('furniture-groups-container');
    if (!container) return;

    if (!resolvedPieces || resolvedPieces.length === 0) {
        container.style.display = 'none';
        return;
    }

    // Mapear en qué placa (1..N) cayó cada pieza individual por su id
    const pieceBoardMap = new Map();
    boards.forEach((b, bIdx) => {
        b.rects.forEach(r => {
            pieceBoardMap.set(r.id, bIdx + 1);
        });
    });

    // Agrupar piezas por mueble respetando el orden de aparición
    const furnitureMap = new Map();
    let totalProjectAreaMm2 = 0;

    resolvedPieces.forEach(p => {
        const fKey = `${p.furnitureId}__${p.furnitureName}`;
        const areaMm2 = p.m1 * p.m2;
        totalProjectAreaMm2 += areaMm2;
        const bNum = pieceBoardMap.get(p.id) || null;

        if (!furnitureMap.has(fKey)) {
            furnitureMap.set(fKey, {
                key: fKey,
                furnitureId: p.furnitureId,
                name: p.furnitureName || 'Mueble',
                dims: p.furnitureDims || '',
                totalPieces: 0,
                totalAreaMm2: 0,
                allIds: [],
                boardCounts: new Map(), // boardNum -> { count, ids: [] }
                partGroups: new Map()   // partKey -> { name, m1, m2, qty, ids: [], boardMap: Map }
            });
        }

        const fGroup = furnitureMap.get(fKey);
        fGroup.totalPieces += 1;
        fGroup.totalAreaMm2 += areaMm2;
        fGroup.allIds.push(p.id);

        if (bNum !== null) {
            if (!fGroup.boardCounts.has(bNum)) {
                fGroup.boardCounts.set(bNum, { count: 0, ids: [] });
            }
            const bc = fGroup.boardCounts.get(bNum);
            bc.count += 1;
            bc.ids.push(p.id);
        }

        const partKey = `${p.name}__${Math.round(p.m1)}__${Math.round(p.m2)}`;
        if (!fGroup.partGroups.has(partKey)) {
            fGroup.partGroups.set(partKey, {
                name: p.name,
                m1: Math.round(p.m1),
                m2: Math.round(p.m2),
                qty: 0,
                ids: [],
                boardBreakdown: new Map() // boardNum -> { count, ids: [] }
            });
        }
        const pg = fGroup.partGroups.get(partKey);
        pg.qty += 1;
        pg.ids.push(p.id);
        if (bNum !== null) {
            if (!pg.boardBreakdown.has(bNum)) {
                pg.boardBreakdown.set(bNum, { count: 0, ids: [] });
            }
            const pb = pg.boardBreakdown.get(bNum);
            pb.count += 1;
            pb.ids.push(p.id);
        }
    });

    const furnitureList = Array.from(furnitureMap.values());
    window.currentFurnitureGroups = furnitureList;

    // Calcular costo total estimado para prorratear por mueble según superficie
    const summary = window.lastPackSummary || { boardsCount: boards.length, totalCuts: 0 };
    const edgeMeters = computeEdgeLinearMeters();
    const grandTotalCost =
        summary.boardsCount * (parseFloat(pricingConfig.boardUnitPrice) || 0) +
        summary.totalCuts * (parseFloat(pricingConfig.cutUnitPrice) || 0) +
        edgeMeters * (parseFloat(pricingConfig.edgeMeterPrice) || 0);

    // Píldoras de filtro rápido por mueble
    let pillsHTML = `
      <button type="button" class="furniture-pill ${activeFurnitureFilter === 'ALL' ? 'active' : ''}"
              onclick="window.setFurnitureFilter('ALL')">
        Todos los muebles (${furnitureList.length})
      </button>
    `;

    furnitureList.forEach((fg, idx) => {
        const accent = FURNITURE_ACCENTS[idx % FURNITURE_ACCENTS.length];
        const isActive = activeFurnitureFilter === fg.key ? 'active' : '';
        const encodedKey = encodeURIComponent(fg.key);
        const allIdsStr = fg.allIds.join(',');
        pillsHTML += `
          <button type="button" class="furniture-pill ${isActive}"
                  onclick="window.setFurnitureFilter('${encodedKey}')"
                  onmouseenter="window.highlightMultipleFromList('${allIdsStr}')"
                  onmouseleave="window.clearHighlightFromSketchup(); if(window.sketchup) window.sketchup.clearHighlight();">
            <span class="furniture-color-dot" style="background:${accent};"></span>
            <span>${fg.name}</span>
            <span style="opacity:0.75;">(${fg.totalPieces})</span>
          </button>
        `;
    });

    let cardsHTML = '';
    furnitureList.forEach((fg, idx) => {
        if (activeFurnitureFilter !== 'ALL' && activeFurnitureFilter !== fg.key) {
            return;
        }

        const accent = FURNITURE_ACCENTS[idx % FURNITURE_ACCENTS.length];
        const areaM2 = (fg.totalAreaMm2 / 1000000).toFixed(2);
        const areaShare = totalProjectAreaMm2 > 0 ? fg.totalAreaMm2 / totalProjectAreaMm2 : 0;
        const sharePct = (areaShare * 100).toFixed(1);
        const estFurnitureCost = grandTotalCost * areaShare;
        const allIdsStr = fg.allIds.join(',');
        const encodedKey = encodeURIComponent(fg.key);

        // Badges de placas donde aparecen piezas de este mueble
        const sortedBoardNums = Array.from(fg.boardCounts.keys()).sort((a, b) => a - b);
        const boardBadgesHTML = sortedBoardNums
            .map(bNum => {
                const info = fg.boardCounts.get(bNum);
                const bIdsStr = info.ids.join(',');
                return `
                  <span class="board-loc-badge"
                        title="Clic para ir a la Placa ${bNum} y resaltar sus ${info.count} pieza(s)"
                        onclick="event.stopPropagation(); window.jumpToBoardAndHighlight(${bNum}, '${bIdsStr}')"
                        onmouseenter="window.highlightMultipleFromList('${bIdsStr}')"
                        onmouseleave="window.clearHighlightFromSketchup(); if(window.sketchup) window.sketchup.clearHighlight();">
                    Placa ${bNum} <strong>(${info.count})</strong>
                  </span>
                `;
            })
            .join('');

        // Filas de cortes de este mueble ordenadas por Medida 2 desc, Medida 1 desc
        const partsArr = Array.from(fg.partGroups.values()).sort((a, b) => {
            if (b.m2 !== a.m2) return b.m2 - a.m2;
            return b.m1 - a.m1;
        });

        let rowsHTML = '';
        partsArr.forEach(part => {
            const pIdsStr = part.ids.join(',');
            const pAreaM2 = (((part.m1 * part.m2) / 1000000) * part.qty).toFixed(2);
            const partBoards = Array.from(part.boardBreakdown.keys())
                .sort((a, b) => a - b)
                .map(bNum => {
                    const pb = part.boardBreakdown.get(bNum);
                    const pbIds = pb.ids.join(',');
                    return `
                      <span class="board-loc-badge"
                            onclick="window.jumpToBoardAndHighlight(${bNum}, '${pbIds}')"
                            onmouseenter="event.stopPropagation(); window.highlightMultipleFromList('${pbIds}')"
                            onmouseleave="window.clearHighlightFromSketchup(); if(window.sketchup) window.sketchup.clearHighlight();">
                        Placa ${bNum}${pb.count > 1 ? ` ×${pb.count}` : ''}
                      </span>
                    `;
                })
                .join(' ');

            const stepperHTML =
                part.qty > 1
                    ? `<button type="button" class="found-step-btn" title="Desmarcar 1 pieza" onclick="event.stopPropagation(); window.stepGroupFound('${pIdsStr}', -1)">−</button>
                       <span class="found-count-tag" data-found-counter>0/${part.qty}</span>
                       <button type="button" class="found-step-btn" title="Marcar 1 pieza más" onclick="event.stopPropagation(); window.stepGroupFound('${pIdsStr}', 1)">+</button>`
                    : '';

            rowsHTML += `
              <tr class="cut-row" data-ids=",${pIdsStr}," data-found-group data-found-ids="${pIdsStr}"
                  onmouseenter="window.highlightMultipleFromList('${pIdsStr}')"
                  onmouseleave="window.clearHighlightFromSketchup(); if(window.sketchup) window.sketchup.clearHighlight();">
                <td class="no-print">
                  <div class="found-check-wrap">
                    <input type="checkbox" class="found-checkbox"
                           title="Marcar / desmarcar todas las piezas de esta fila"
                           onclick="event.stopPropagation(); window.toggleGroupFound('${pIdsStr}', this)">
                    ${stepperHTML}
                  </div>
                </td>
                <td class="part-name-cell"><strong>${part.name}</strong></td>
                <td><strong>${part.qty}</strong></td>
                <td>${part.m1} mm</td>
                <td>${part.m2} mm</td>
                <td><div style="display:flex; gap:5px; flex-wrap:wrap;">${partBoards}</div></td>
                <td>${pAreaM2} m²</td>
              </tr>
            `;
        });

        cardsHTML += `
          <details class="furniture-card" open style="border-left: 4px solid ${accent};">
            <summary class="furniture-card-summary"
                     onmouseenter="window.highlightMultipleFromList('${allIdsStr}')"
                     onmouseleave="window.clearHighlightFromSketchup(); if(window.sketchup) window.sketchup.clearHighlight();">
              <div class="furniture-title-group">
                <span class="furniture-color-dot" style="background:${accent};"></span>
                <span class="furniture-title">${fg.name}</span>
                ${fg.dims ? `<span class="furniture-dims-badge">Volumen: ${fg.dims}</span>` : ''}
              </div>
              <div class="furniture-meta-group">
                <span class="furniture-found-pill no-print" data-furniture-found-badge data-found-ids="${allIdsStr}" title="Cortes encontrados de este mueble">0/${fg.totalPieces}</span>
                <span class="furniture-stat-pill">${fg.totalPieces} piezas (${partsArr.length} medidas)</span>
                <span class="furniture-stat-pill">${areaM2} m² (${sharePct}%)</span>
                <span class="furniture-price-pill" title="Costo proporcional estimado según m² ocupados">${formatARS(estFurnitureCost)}</span>
              </div>
            </summary>
            <div class="furniture-card-body">
              <div class="furniture-card-toolbar no-print">
                <div class="furniture-boards-row">
                  <span>Distribución en placas:</span>
                  ${boardBadgesHTML}
                </div>
                <div style="display:flex; gap:8px; flex-wrap:wrap;">
                  <button type="button" class="btn-secondary btn-xs"
                          onclick="window.highlightMultipleFromList('${allIdsStr}')">
                    Resaltar en Planos y SketchUp
                  </button>
                  <button type="button" class="btn-secondary btn-xs"
                          onclick="window.copyFurnitureCSV('${encodedKey}', this)">
                    Copiar CSV de este mueble
                  </button>
                </div>
              </div>
              <table class="cut-table">
                <thead>
                  <tr>
                    <th class="no-print" style="width:108px;">Encontrado</th>
                    <th>Pieza del Mueble</th>
                    <th style="width:90px;">Cantidad</th>
                    <th style="width:155px;">Medida 1 · Veta</th>
                    <th style="width:175px;">Medida 2 · Contra Veta</th>
                    <th>Ubicación en Placas</th>
                    <th style="width:105px;">Sup. (m²)</th>
                  </tr>
                </thead>
                <tbody>
                  ${rowsHTML}
                </tbody>
              </table>
            </div>
          </details>
        `;
    });

    container.style.display = 'block';
    container.innerHTML = `
      <div class="furniture-header-bar">
        <div>
          <h3>Cortes Agrupados por Mueble (${furnitureList.length})</h3>
          <p class="maderera-subtitle">Pasá el mouse por cualquier mueble, pieza o placa para resaltarlo en los planos y en SketchUp.</p>
        </div>
        <div class="no-print" style="display:flex; gap:8px;">
          <button type="button" class="btn-secondary btn-xs" onclick="window.toggleAllFurnitureCards(true)">Expandir todos</button>
          <button type="button" class="btn-secondary btn-xs" onclick="window.toggleAllFurnitureCards(false)">Colapsar todos</button>
        </div>
      </div>
      <div class="furniture-nav-pills no-print">${pillsHTML}</div>
      <div class="furniture-grid">${cardsHTML}</div>
    `;
    syncFoundUI();
}

window.setFurnitureFilter = function (encodedOrAll) {
    activeFurnitureFilter = encodedOrAll === 'ALL' ? 'ALL' : decodeURIComponent(encodedOrAll);
    if (window.lastResolvedPieces && window.lastBoards) {
        renderFurnitureBreakdown(window.lastResolvedPieces, window.lastBoards);
    }
    if (activeFurnitureFilter !== 'ALL' && window.currentFurnitureGroups) {
        const fg = window.currentFurnitureGroups.find(g => g.key === activeFurnitureFilter);
        if (fg) {
            window.highlightMultipleFromList(fg.allIds.join(','));
        }
    } else {
        window.clearHighlightFromSketchup();
        if (window.sketchup) window.sketchup.clearHighlight();
    }
};

window.toggleAllFurnitureCards = function (openState) {
    document.querySelectorAll('#furniture-groups-container details.furniture-card').forEach(el => {
        el.open = openState;
    });
};

window.jumpToBoardAndHighlight = function (boardNum, idsStr) {
    const boardEl = document.getElementById(`board-card-${boardNum}`);
    if (boardEl) {
        boardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    window.highlightMultipleFromList(idsStr);
};

window.copyFurnitureCSV = function (encodedKey, btnEl) {
    const key = decodeURIComponent(encodedKey);
    const fg = (window.currentFurnitureGroups || []).find(g => g.key === key);
    if (!fg) return;

    const lines = ['Cantidad,Medida 1,Medida 2,Canto 1,Canto 2,Aclaracion'];
    fg.partGroups.forEach(part => {
        lines.push(`${part.qty},${part.m1},${part.m2},0,0,`);
    });
    const csvText = lines.join('\r\n') + '\r\n';
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(csvText).then(() => {
            const orig = btnEl.innerText;
            btnEl.innerText = '¡CSV Copiado!';
            setTimeout(() => {
                btnEl.innerText = orig;
            }, 1800);
        });
    }
};

// ============================================================================
// CALCULADORA DE COSTOS DINÁMICA ("Cotización de materiales y producción")
// ============================================================================
function computeEdgeLinearMeters() {
    const groupedArr = window.currentGroupedList || [];
    let totalMm = 0;
    groupedArr.forEach(g => {
        const cfg = groupSettings[g.baseKey] || { canto1: 0, canto2: 0 };
        const c1 = Math.max(0, Math.min(2, parseInt(cfg.canto1, 10) || 0));
        const c2 = Math.max(0, Math.min(2, parseInt(cfg.canto2, 10) || 0));
        totalMm += (c1 * g.m1 + c2 * g.m2) * g.qty;
    });
    return totalMm / 1000;
}

function renderQuoteCalculator() {
    const quoteEl = document.getElementById('quote-container');
    const summary = window.lastPackSummary;
    if (!summary) {
        quoteEl.style.display = 'none';
        return;
    }

    const boardsQty = summary.boardsCount;
    const cutsQty = summary.totalCuts;
    const edgeMeters = computeEdgeLinearMeters();

    const boardSubtotal = boardsQty * (parseFloat(pricingConfig.boardUnitPrice) || 0);
    const cutsSubtotal = cutsQty * (parseFloat(pricingConfig.cutUnitPrice) || 0);
    const edgeSubtotal = edgeMeters * (parseFloat(pricingConfig.edgeMeterPrice) || 0);
    const grandTotal = boardSubtotal + cutsSubtotal + edgeSubtotal;

    quoteEl.style.display = 'block';
    quoteEl.innerHTML = `
      <div class="quote-header">
        <div>
          <span class="quote-step-pill">Paso 4: Resultado de la Optimización</span>
          <h3>Cotización de materiales y producción</h3>
        </div>
        <div class="quote-presets no-print">
          <span style="font-size:12px; color:var(--text-muted);">Presets corte:</span>
          <button type="button" class="btn-chip" onclick="window.setCutUnitPrice(1900)">$ 1.900</button>
          <button type="button" class="btn-chip" onclick="window.setCutUnitPrice(1994.31)">$ 1.994,31 (San Francisco)</button>
        </div>
      </div>

      <table class="quote-table">
        <thead>
          <tr>
            <th style="width: 110px;">Cantidad</th>
            <th>Producto / Concepto</th>
            <th style="width: 210px;">Precio unitario ($ ARS)</th>
            <th style="width: 190px; text-align:right;">Total</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><span class="quote-qty-badge">${boardsQty}</span></td>
            <td>
              <input type="text" class="quote-name-input" value="${pricingConfig.boardName.replace(/"/g, '&quot;')}"
                     oninput="window.updatePricingField('boardName', this.value)" />
            </td>
            <td>
              <div class="currency-input-wrap">
                <span>$</span>
                <input type="number" step="0.01" class="quote-price-input" value="${pricingConfig.boardUnitPrice}"
                       oninput="window.updatePricingField('boardUnitPrice', this.value)" />
              </div>
            </td>
            <td class="quote-amount" id="quote-board-total">${formatARS(boardSubtotal)}</td>
          </tr>
          <tr>
            <td><span class="quote-qty-badge">${cutsQty}</span></td>
            <td>
              <div style="display:flex; align-items:center; gap:8px;">
                <input type="text" class="quote-name-input" value="${pricingConfig.cutServiceName.replace(/"/g, '&quot;')}"
                       oninput="window.updatePricingField('cutServiceName', this.value)" />
                <span class="quote-hint">(${summary.totalPieces} piezas · guillotina 3 etapas)</span>
              </div>
            </td>
            <td>
              <div class="currency-input-wrap">
                <span>$</span>
                <input type="number" step="0.01" class="quote-price-input" value="${pricingConfig.cutUnitPrice}"
                       oninput="window.updatePricingField('cutUnitPrice', this.value)" />
              </div>
            </td>
            <td class="quote-amount" id="quote-cuts-total">${formatARS(cutsSubtotal)}</td>
          </tr>
          <tr class="${edgeMeters > 0 || pricingConfig.edgeMeterPrice > 0 ? '' : 'quote-row-muted'}">
            <td><span class="quote-qty-badge" id="quote-edge-qty">${edgeMeters.toFixed(1)} m</span></td>
            <td>
              <span>PEGADO DE CANTOS / FILO PVC (Calculado según Canto 1 y Canto 2)</span>
            </td>
            <td>
              <div class="currency-input-wrap">
                <span>$</span>
                <input type="number" step="0.01" class="quote-price-input" placeholder="0.00" value="${pricingConfig.edgeMeterPrice}"
                       oninput="window.updatePricingField('edgeMeterPrice', this.value)" />
              </div>
            </td>
            <td class="quote-amount" id="quote-edge-total">${formatARS(edgeSubtotal)}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td colspan="2" class="quote-footer-meta">
              Costo promedio por pieza: <strong>${formatARS(grandTotal / Math.max(1, summary.totalPieces))}</strong> ·
              Incidencia servicio de corte: <strong>${grandTotal > 0 ? ((cutsSubtotal / grandTotal) * 100).toFixed(1) : 0}%</strong>
            </td>
            <td class="quote-total-label">Total Estimado :</td>
            <td class="quote-grand-total" id="quote-grand-total">${formatARS(grandTotal)}</td>
          </tr>
        </tfoot>
      </table>
    `;
}

window.updatePricingField = function (field, rawValue) {
    if (field === 'boardName' || field === 'cutServiceName') {
        pricingConfig[field] = rawValue;
    } else {
        pricingConfig[field] = parseFloat(rawValue) || 0;
    }
    savePricingConfig();

    const summary = window.lastPackSummary;
    if (!summary) return;

    const boardsQty = summary.boardsCount;
    const cutsQty = summary.totalCuts;
    const edgeMeters = computeEdgeLinearMeters();

    const boardSubtotal = boardsQty * (parseFloat(pricingConfig.boardUnitPrice) || 0);
    const cutsSubtotal = cutsQty * (parseFloat(pricingConfig.cutUnitPrice) || 0);
    const edgeSubtotal = edgeMeters * (parseFloat(pricingConfig.edgeMeterPrice) || 0);
    const grandTotal = boardSubtotal + cutsSubtotal + edgeSubtotal;

    const bEl = document.getElementById('quote-board-total');
    const cEl = document.getElementById('quote-cuts-total');
    const eEl = document.getElementById('quote-edge-total');
    const eqEl = document.getElementById('quote-edge-qty');
    const gEl = document.getElementById('quote-grand-total');

    if (bEl) bEl.textContent = formatARS(boardSubtotal);
    if (cEl) cEl.textContent = formatARS(cutsSubtotal);
    if (eEl) eEl.textContent = formatARS(edgeSubtotal);
    if (eqEl) eqEl.textContent = `${edgeMeters.toFixed(1)} m`;
    if (gEl) gEl.textContent = formatARS(grandTotal);
};

window.setCutUnitPrice = function (price) {
    pricingConfig.cutUnitPrice = price;
    savePricingConfig();
    renderQuoteCalculator();
};

function renderCutTable() {
    const groupedArr = window.currentGroupedList || [];
    const { usableL, usableW } = getUsableBoardBounds();
    const csvPreviewText = buildMadereraCSVString();

    let tableHTML = `
    <div class="print-section">
      <div class="section-header-row">
        <div>
          <h3 style="border:none; padding:0; margin:0;">Planilla de Cortes · Formato Maderera (CSV)</h3>
          <p class="maderera-subtitle">1° Medida = <strong>VETA</strong> (máx. ${usableL} mm) · 2° Medida = <strong>CONTRA VETA</strong> (máx. ${usableW} mm) · Mínimo: <strong>60×60 mm</strong></p>
        </div>
        <div class="table-controls no-print">
          <label class="toggle-label">
            <input type="checkbox" id="toggleAutoAclaracion" ${includePieceNameInAclaracion ? 'checked' : ''} onchange="window.toggleAutoAclaracion(this.checked)">
            <span>Incluir nombre en Aclaración</span>
          </label>
          <label class="toggle-label" title="Ajusta automáticamente lados menores a 60 mm (a 60 mm) y lados mayores al área útil de la placa tras refilado (a ${usableL}×${usableW} mm).">
            <input type="checkbox" id="toggleClampRange" ${clampBoardRange ? 'checked' : ''} onchange="window.toggleClampBoardRange(this.checked)">
            <span>Ajustar a rango placa (60mm – ${usableL}×${usableW}mm)</span>
          </label>
          <button type="button" class="btn-secondary" onclick="window.copyMadereraCSV(this)">Copiar CSV</button>
          <button type="button" onclick="window.exportMadereraCSV()">Descargar CSV</button>
        </div>
      </div>

      <table class="cut-table">
        <thead>
          <tr>
            <th class="no-print" style="width:96px;">Encontrado</th>
            <th>Pieza (Ref.)</th>
            <th>Cantidad</th>
            <th>Medida 1 · Veta (mm)</th>
            <th class="no-print" style="width:42px; text-align:center;">Veta</th>
            <th>Medida 2 · Contra Veta (mm)</th>
            <th>Canto 1</th>
            <th>Canto 2</th>
            <th>Aclaración</th>
            <th>Sup. (m²)</th>
          </tr>
        </thead>
        <tbody>
    `;

    groupedArr.forEach(g => {
        const cfg = groupSettings[g.baseKey] || { swapped: false, canto1: 0, canto2: 0, aclaracion: '' };
        const areaStr = (((g.m1 * g.m2) / 1000000) * g.qty).toFixed(2);
        const idsStr = g.ids.join(',');
        const encodedKey = encodeURIComponent(g.baseKey);

        const warn1 = g.m1 < MIN_MADERERA_MM || g.m1 > usableL ? 'dim-warn' : '';
        const warn2 = g.m2 < MIN_MADERERA_MM || g.m2 > usableW ? 'dim-warn' : '';

        const adj1 =
            clampBoardRange && g.rawM1 !== g.m1
                ? ` <span class="orig-dim-note" title="Medida en modelo: ${g.rawM1} mm">(orig. ${g.rawM1})</span>`
                : '';
        const adj2 =
            clampBoardRange && g.rawM2 !== g.m2
                ? ` <span class="orig-dim-note" title="Medida en modelo: ${g.rawM2} mm">(orig. ${g.rawM2})</span>`
                : '';

        let statusBadge = '';
        if (g.isOverMax) {
            statusBadge += clampBoardRange
                ? `<span class="min-adjusted-badge" title="Recortada al largo/ancho útil de la placa (${usableL}×${usableW} mm)">Máx. ${usableL}mm</span>`
                : `<span class="min-warning-badge" title="Excede el rango útil de la placa (${usableL}×${usableW} mm)">&gt; Placa</span>`;
        }
        if (g.isUnderMin) {
            statusBadge += clampBoardRange
                ? `<span class="min-adjusted-badge" title="Ajustada automáticamente al mínimo de 60 mm">Mín. 60mm</span>`
                : `<span class="min-warning-badge" title="Maderera San Francisco rechaza lados menores a 60 mm">&lt; 60mm</span>`;
        }

        const cutStepperHTML =
            g.qty > 1
                ? `<span class="found-count-tag" data-found-counter>0/${g.qty}</span>`
                : '';

        tableHTML += `
          <tr data-ids=",${idsStr}," data-found-group data-found-ids="${idsStr}" class="cut-row"
              onmouseenter="if(window.sketchup) window.sketchup.highlightParts('${idsStr}')"
              onmouseleave="if(window.sketchup) window.sketchup.clearHighlight()">
            <td class="no-print">
              <div class="found-check-wrap">
                <input type="checkbox" class="found-checkbox"
                       title="Marcar como encontrado"
                       onclick="event.stopPropagation(); window.toggleGroupFound('${idsStr}', this)">
                ${cutStepperHTML}
              </div>
            </td>
            <td class="part-name-cell"><strong>${g.name}</strong> ${statusBadge}</td>
            <td><strong>${g.qty}</strong></td>
            <td class="${warn1}">${g.m1}${adj1}</td>
            <td class="no-print" style="text-align:center;">
              <button type="button" class="btn-swap" title="Invertir Medida 1 (Veta) y Medida 2 (Contra Veta)" onclick="window.swapGrain('${encodedKey}')">⇄</button>
            </td>
            <td class="${warn2}">${g.m2}${adj2}</td>
            <td>
              <select class="table-select" onchange="window.updateGroupCanto('${encodedKey}', 1, this.value)">
                <option value="0" ${cfg.canto1 === 0 ? 'selected' : ''}>0</option>
                <option value="1" ${cfg.canto1 === 1 ? 'selected' : ''}>1</option>
                <option value="2" ${cfg.canto1 === 2 ? 'selected' : ''}>2</option>
              </select>
            </td>
            <td>
              <select class="table-select" onchange="window.updateGroupCanto('${encodedKey}', 2, this.value)">
                <option value="0" ${cfg.canto2 === 0 ? 'selected' : ''}>0</option>
                <option value="1" ${cfg.canto2 === 1 ? 'selected' : ''}>1</option>
                <option value="2" ${cfg.canto2 === 2 ? 'selected' : ''}>2</option>
              </select>
            </td>
            <td>
              <input type="text" class="table-input" placeholder="(Opcional)" value="${cfg.aclaracion.replace(/"/g, '&quot;')}"
                     oninput="window.updateGroupAclaracion('${encodedKey}', this.value)">
            </td>
            <td>${areaStr}</td>
          </tr>
        `;
    });

    tableHTML += `
        </tbody>
      </table>

      <details class="csv-preview-details no-print">
        <summary>Ver vista previa exacta del archivo CSV</summary>
        <pre id="csv-preview-box" class="csv-preview-code">${csvPreviewText}</pre>
      </details>
    </div>`;

    document.getElementById('cut-list').innerHTML = tableHTML;
    syncFoundUI();
}

window.swapGrain = function (encodedKey) {
    const key = decodeURIComponent(encodedKey);
    if (groupSettings[key]) {
        groupSettings[key].swapped = !groupSettings[key].swapped;
        if (window.lastPieces) {
            packAndDraw(window.lastPieces);
        }
    }
};

window.updateGroupCanto = function (encodedKey, cantoIndex, value) {
    const key = decodeURIComponent(encodedKey);
    if (!groupSettings[key]) return;
    const parsed = Math.max(0, Math.min(2, parseInt(value, 10) || 0));
    if (cantoIndex === 1) groupSettings[key].canto1 = parsed;
    else groupSettings[key].canto2 = parsed;
    const previewBox = document.getElementById('csv-preview-box');
    if (previewBox) previewBox.textContent = buildMadereraCSVString();
    window.updatePricingField('edgeMeterPrice', pricingConfig.edgeMeterPrice);
};

window.updateGroupAclaracion = function (encodedKey, value) {
    const key = decodeURIComponent(encodedKey);
    if (!groupSettings[key]) return;
    groupSettings[key].aclaracion = sanitizeAclaracion(value);
    const previewBox = document.getElementById('csv-preview-box');
    if (previewBox) previewBox.textContent = buildMadereraCSVString();
};

window.toggleAutoAclaracion = function (checked) {
    includePieceNameInAclaracion = checked;
    const groupedArr = window.currentGroupedList || [];
    groupedArr.forEach(g => {
        if (groupSettings[g.baseKey]) {
            groupSettings[g.baseKey].aclaracion = checked ? sanitizeAclaracion(g.name) : '';
        }
    });
    renderCutTable();
};

window.toggleClampBoardRange = function (checked) {
    clampBoardRange = checked;
    if (window.lastPieces) {
        packAndDraw(window.lastPieces);
    }
};

function buildMadereraCSVString() {
    const groupedArr = window.currentGroupedList || [];
    const { usableL, usableW } = getUsableBoardBounds();
    const header = 'Cantidad,Medida 1,Medida 2,Canto 1,Canto 2,Aclaracion';

    const consolidated = new Map();

    groupedArr.forEach(g => {
        const cfg = groupSettings[g.baseKey] || { canto1: 0, canto2: 0, aclaracion: '' };
        let m1 = Math.round(g.m1);
        let m2 = Math.round(g.m2);

        if (clampBoardRange) {
            m1 = Math.min(usableL, Math.max(MIN_MADERERA_MM, m1));
            m2 = Math.min(usableW, Math.max(MIN_MADERERA_MM, m2));
        }

        const c1 = Math.round(cfg.canto1 || 0);
        const c2 = Math.round(cfg.canto2 || 0);
        const acl = sanitizeAclaracion(cfg.aclaracion);

        const rowKey = `${m1}_${m2}_${c1}_${c2}_${acl}`;
        if (!consolidated.has(rowKey)) {
            consolidated.set(rowKey, {
                qty: g.qty,
                m1: m1,
                m2: m2,
                c1: c1,
                c2: c2,
                acl: acl
            });
        } else {
            consolidated.get(rowKey).qty += g.qty;
        }
    });

    const lines = [header];
    consolidated.forEach(row => {
        lines.push(`${row.qty},${row.m1},${row.m2},${row.c1},${row.c2},${row.acl}`);
    });

    return lines.join('\r\n') + '\r\n';
}

window.copyMadereraCSV = function (btnEl) {
    const csvContent = buildMadereraCSVString();
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(csvContent).then(() => {
            const orig = btnEl.innerText;
            btnEl.innerText = '¡Copiado!';
            setTimeout(() => {
                btnEl.innerText = orig;
            }, 1800);
        });
    }
};

window.exportMadereraCSV = function () {
    const csvContent = buildMadereraCSVString();
    const projName = (document.getElementById('projectName').value || 'cortes_maderera')
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, '_');
    const filename = `${projName}_san_francisco.csv`;

    if (window.sketchup && window.sketchup.exportCSV) {
        window.sketchup.exportCSV(JSON.stringify({ filename: filename, csv: csvContent }));
        return;
    }

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
};

window.requestExplodedView = function (id, btn) {
    if (window.sketchup && window.sketchup.generateExplodedView) {
        btn.disabled = true;
        btn.innerText = 'Generando...';
        window.sketchup.generateExplodedView(id.toString());
    }
};

window.receiveExplodedView = function (data) {
    if (!data || !data.id) return;
    const container = document.getElementById(`exploded-${data.id}`);
    if (container) {
        container.style.display = 'flex';
        container.innerHTML = `<img src="${data.image}" style="max-width: 100%; height: auto; border-radius: 6px; border: 1px solid var(--border); margin-top: 8px;" alt="Despiece Explosivo" />`;
    }
};

window.highlightMultipleFromList = function (idsStr) {
    document.querySelectorAll('.cut-rect').forEach(el => {
        applyRectStyle(el, false);
    });
    parseIdsList(idsStr).forEach(id => {
        const rect = document.getElementById('svg-rect-' + id);
        if (rect) applyRectStyle(rect, true);
    });
    if (window.sketchup) window.sketchup.highlightParts(idsStr);
};

window.highlightFromSketchup = function (part_id) {
    const isDark = document.body.classList.contains('dark');

    document.querySelectorAll('.cut-rect').forEach(el => {
        applyRectStyle(el, false);
    });
    const rect = document.getElementById('svg-rect-' + part_id);
    if (rect) {
        applyRectStyle(rect, true);
        rect.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    document.querySelectorAll('.cut-row').forEach(el => {
        el.style.backgroundColor = '';
    });
    const row = document.querySelector(`tr[data-ids*=",${part_id},"]`);
    if (row) {
        row.style.backgroundColor = isDark ? '#1e3a8a' : '#dbeafe';
        if (!rect) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
};

window.clearHighlightFromSketchup = function () {
    document.querySelectorAll('.cut-rect').forEach(el => {
        applyRectStyle(el, false);
    });
    document.querySelectorAll('.cut-row').forEach(el => {
        el.style.backgroundColor = '';
    });
};
