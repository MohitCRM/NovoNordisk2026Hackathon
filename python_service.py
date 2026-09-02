import subprocess
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import json

app = FastAPI(title="Python Pipeline Microservice")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # Since it's local dev, allow all
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/health")
def health_check():
    return {"status": "healthy"}

@app.post("/run-forecast")
def run_forecast():
    """
    Triggers the full 12-week LightGBM forecast pipeline and saves it to MongoDB.
    """
    try:
        print("Extracting live data from MongoDB...")
        subprocess.run([".venv/bin/python", "extract_mongo_data.py"], check=True)
        
        # 1. Build Features
        print("Running build_features.py...")
        subprocess.run([".venv/bin/python", "build_features.py", "--max_horizon", "12"], check=True)
        
        # 2. Train LightGBM & Predict
        print("Running train_lightgbm-2.py...")
        subprocess.run([".venv/bin/python", "train_lightgbm-2.py", "--max_horizon", "12", "--forecast"], check=True)
        
        # 3. Calculate DOH bounds & format
        print("Running calculate_inventory_and_doh.py...")
        subprocess.run([".venv/bin/python", "calculate_inventory_and_doh.py"], check=True)
        
        # 4. Save to Database (Reusing the Node.js seed script)
        # Note: We run it with cwd="backend" since the script looks for its .env there
        print("Running seed_forecasts.js to append to MongoDB...")
        subprocess.run(["node", "seed_forecasts.js"], cwd="backend", check=True)
        
        return {
            "success": True,
            "message": "Forecast pipeline completed and database updated successfully."
        }
    except subprocess.CalledProcessError as e:
        print("Pipeline Failed:", getattr(e, 'stderr', str(e)))
        raise HTTPException(status_code=500, detail=f"Pipeline failed at command: {' '.join(e.cmd)}")
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

import numpy as np
from typing import List, Dict, Any

class AnomalyRequest(BaseModel):
    series_id: str
    actuals: List[Dict[str, Any]]

@app.post("/detect-anomaly")
def detect_anomaly(req: AnomalyRequest):
    try:
        actuals = req.actuals
        if len(actuals) < 8:
            raise HTTPException(status_code=400, detail="Need at least 8 weeks of data")
        
        # We need the first 7 weeks for the baseline, and the last (8th) week for the observation
        baseline = actuals[:-1]
        observed = actuals[-1]
        
        def compute_anomaly(metric_name):
            values = [a.get(metric_name, 0) for a in baseline]
            obs = observed.get(metric_name, 0)
            
            mean_val = np.mean(values)
            std_val = np.std(values)
            
            # Avoid division by zero
            if std_val == 0:
                z_score = 0.0
            else:
                z_score = (obs - mean_val) / std_val
                
            is_anomalous = abs(z_score) > 2.5
            
            return {
                "observed_value": obs,
                "rolling_mean": float(mean_val),
                "rolling_std": float(std_val),
                "z_score": float(z_score),
                "is_anomalous": bool(is_anomalous)
            }
        
        return {
            "success": True,
            "data": {
                "demand": compute_anomaly("demand"),
                "supply": compute_anomaly("supply")
            }
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

class RefreshSingleForecastRequest(BaseModel):
    series_id: str
    region: str
    brand: str
    country: str
    mrp: str
    product_group: str

@app.post("/refresh-single-forecast")
def refresh_single_forecast(req: RefreshSingleForecastRequest):
    try:
        print("Extracting live data from MongoDB for single series refresh...")
        subprocess.run([".venv/bin/python", "extract_mongo_data.py"], check=True)
        
        print("Rebuilding features to capture latest data point...")
        subprocess.run([".venv/bin/python", "build_features.py", "--max_horizon", "12"], check=True)
        
        # Run predict_single_series.py
        result = subprocess.run(
            [
                ".venv/bin/python", "predict_single_series.py",
                "--region", req.region,
                "--brand", req.brand,
                "--country", req.country,
                "--mrp", req.mrp,
                "--product_group", req.product_group
            ],
            capture_output=True,
            text=True,
            check=True
        )
        
        output = json.loads(result.stdout)
        if not output.get("success"):
            raise HTTPException(status_code=400, detail=output.get("message"))
            
        return output
    except subprocess.CalledProcessError as e:
        print("Pipeline Failed:", getattr(e, 'stderr', str(e)))
        raise HTTPException(status_code=500, detail=f"Pipeline failed: {e.stderr}")
    except json.JSONDecodeError as e:
        raise HTTPException(status_code=500, detail=f"Failed to parse python output")
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    # Run the server on port 8000
    uvicorn.run(app, host="0.0.0.0", port=8000)
