"""
RoadAssist ML Microservice — FastAPI
Endpoints:
  POST /recommend         — Smart provider recommendation
  POST /predict-breakdown — Road breakdown risk prediction
  POST /fuel-demand       — Fuel demand prediction
  GET  /risk-insights     — Sample road risk insights
  GET  /health            — Health check
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional
import math
import numpy as np
import pandas as pd
import joblib
import os
from pathlib import Path
from datetime import datetime

app = FastAPI(title="RoadAssist ML Service", version="1.0.0")

allowed_origins = [
    o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── Load Models (on startup) ───────────────────────────────────────────────
MODEL_DIR = Path(__file__).parent / "models"
breakdown_model = None
fuel_model = None


@app.on_event("startup")
async def load_models():
    global breakdown_model, fuel_model
    try:
        breakdown_model = joblib.load(MODEL_DIR / "breakdown_predictor.pkl")
        print("[OK] Breakdown model loaded")
    except Exception as exc:
        breakdown_model = None
        print(f"[WARN] Breakdown model unavailable ({type(exc).__name__}: {exc}) -- using rule-based fallback")

    try:
        fuel_model = joblib.load(MODEL_DIR / "fuel_demand.pkl")
        print("[OK] Fuel demand model loaded")
    except Exception as exc:
        fuel_model = None
        print(f"[WARN] Fuel model unavailable ({type(exc).__name__}: {exc}) -- using rule-based fallback")


# ─── Schemas ────────────────────────────────────────────────────────────────
class RecommendRequest(BaseModel):
    service_type: str
    lat: float
    lng: float
    providers: Optional[List[dict]] = None


class BreakdownRequest(BaseModel):
    lat: float
    lng: float
    highway_code: Optional[str] = None
    hour: Optional[int] = None
    temperature: Optional[float] = None
    rainfall: Optional[float] = None


class FuelDemandRequest(BaseModel):
    lat: float
    lng: float
    hour: Optional[int] = None
    day_of_week: Optional[int] = None
    is_holiday: Optional[bool] = False


# ─── Helpers ────────────────────────────────────────────────────────────────
def haversine(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    R = 6371.0
    dlat = (lat2 - lat1) * np.pi / 180.0
    dlng = (lng2 - lng1) * np.pi / 180.0
    a = np.sin(dlat / 2) ** 2 + np.cos(lat1 * np.pi / 180.0) * np.cos(lat2 * np.pi / 180.0) * np.sin(dlng / 2) ** 2
    return float(R * 2 * np.arctan2(np.sqrt(a), np.sqrt(1 - a)))


def to_finite_float(value) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    return num if math.isfinite(num) else None


# ─── Provider Recommendation ────────────────────────────────────────────────
@app.post("/recommend")
async def recommend_provider(req: RecommendRequest):
    """
    ML-based provider recommendation.
    Score = (0.50 * (1 / (dist + 0.5)) + 0.30 * rating_norm + 0.20 * jobs_norm) * service_match
    Returns top provider_id.
    """
    providers = req.providers or []
    if not providers:
        return {"provider_id": None, "reason": "No providers supplied"}

    scores = []
    for p in providers:
        if not isinstance(p, dict) or not p.get("id"):
            continue
        if not p.get("is_available", True):
            continue

        plat = to_finite_float(p.get("lat"))
        plng = to_finite_float(p.get("lng"))
        if plat is None or plng is None:
            # Never treat missing coordinates as being at the user's location
            continue

        dist = haversine(req.lat, req.lng, plat, plng)
        dist_score = 1.0 / (dist + 0.5)

        rating = to_finite_float(p.get("rating"))
        rating_score = (rating if rating is not None else 4.0) / 5.0

        total_jobs = to_finite_float(p.get("total_jobs"))
        jobs_score = min((total_jobs if total_jobs is not None else 0.0) / 100.0, 1.0)

        service_types = p.get("service_types") or []
        service_match = 1.2 if req.service_type in service_types else 0.5

        composite = (dist_score * 0.5 + rating_score * 0.3 + jobs_score * 0.2) * service_match
        scores.append({"id": p["id"], "score": composite, "dist_km": round(dist, 2)})

    if not scores:
        return {"provider_id": None, "reason": "No available providers with valid coordinates"}

    best = max(scores, key=lambda x: x["score"])
    return {
        "provider_id": best["id"],
        "score": round(best["score"], 4),
        "dist_km": best["dist_km"],
        "algorithm": "weighted_composite_v1"
    }


# ─── Breakdown Risk Prediction ──────────────────────────────────────────────
@app.post("/predict-breakdown")
async def predict_breakdown(req: BreakdownRequest):
    """
    Predicts breakdown probability for a road segment.
    Returns risk_score (0-1) and risk_level (low/medium/high/critical).
    """
    now = datetime.now()
    hour = req.hour if req.hour is not None else now.hour
    temp = req.temperature if req.temperature is not None else 28.0
    rain = req.rainfall if req.rainfall is not None else 0.0

    features = pd.DataFrame([{
        "lat": req.lat,
        "lng": req.lng,
        "hour": hour,
        "dow": now.weekday(),
        "temperature": temp,
        "rainfall": rain,
        "heavy_rain": 1 if rain > 15 else 0,
        "peak_hour": 1 if (8 <= hour <= 10 or 17 <= hour <= 19) else 0,
    }])

    if breakdown_model is not None:
        score = float(breakdown_model.predict_proba(features)[0][1])
    else:
        score = 0.1
        if rain > 20:
            score += 0.4
        elif rain > 5:
            score += 0.2
        if 0 <= hour <= 4:
            score += 0.15
        if temp > 40:
            score += 0.1
        score = min(score, 1.0)

    level = "low" if score < 0.3 else "medium" if score < 0.6 else "high" if score < 0.8 else "critical"

    return {
        "risk_score": round(score, 3),
        "risk_level": level,
        "factors": {
            "weather": "high" if rain > 10 else "normal",
            "time": "peak" if (8 <= hour <= 10 or 17 <= hour <= 19) else "off-peak",
            "temperature": "extreme" if temp > 42 else "normal"
        }
    }


# ─── Fuel Demand Prediction ─────────────────────────────────────────────────
@app.post("/fuel-demand")
async def predict_fuel_demand(req: FuelDemandRequest):
    """
    Predicts fuel demand level for a location.
    Helps fuel providers pre-position stock.
    """
    now = datetime.now()
    hour = req.hour if req.hour is not None else now.hour
    dow = req.day_of_week if req.day_of_week is not None else now.weekday()

    features = pd.DataFrame([{
        "lat": req.lat,
        "lng": req.lng,
        "hour": hour,
        "dow": dow,
        "is_holiday": int(bool(req.is_holiday)),
    }])

    if fuel_model is not None:
        demand = float(fuel_model.predict(features)[0])
    else:
        base = 50
        if 7 <= hour <= 10 or 17 <= hour <= 21:
            base += 30
        if dow >= 5:
            base += 20
        if req.is_holiday:
            base += 40
        demand = min(base, 100)

    level = "low" if demand < 40 else "medium" if demand < 70 else "high"
    return {
        "demand_score": round(demand, 1),
        "demand_level": level,
        "recommended_stock_multiplier": round(demand / 50, 2)
    }


# ─── Road Risk Insights (sample corridor insights) ──────────────────────────
@app.get("/risk-insights")
async def risk_insights():
    """Sample road risk insights for dashboard display (marked as simulated)."""
    return {
        "is_simulated": True,
        "source": "static_sample",
        "insights": [
            {
                "route": "NH-44 near Nagpur",
                "level": "high",
                "icon": "⚠️",
                "message": "Sample alert: NH-44 near Nagpur — 3 breakdown reports in the last hour. Fuel stations sparse next 80 km.",
                "risk_score": 0.78
            },
            {
                "route": "Hyderabad ORR",
                "level": "medium",
                "icon": "🔶",
                "message": "Sample alert: Hyderabad ORR — Peak hour congestion. Expected fuel consumption +18% above normal.",
                "risk_score": 0.52
            },
            {
                "route": "Mumbai–Pune Expressway",
                "level": "low",
                "icon": "✅",
                "message": "Sample alert: Mumbai–Pune Expressway — No breakdown incidents. Fuel stations every 15 km.",
                "risk_score": 0.15
            }
        ],
        "updated_at": datetime.now().isoformat()
    }


# ─── Health Check ────────────────────────────────────────────────────────────
@app.get("/health")
async def health():
    return {
        "status": "ok",
        "models": {
            "breakdown": breakdown_model is not None,
            "fuel_demand": fuel_model is not None
        },
        "timestamp": datetime.now().isoformat()
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
