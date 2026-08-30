import subprocess
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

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

@app.post("/trigger-pipeline")
def trigger_pipeline():
    """
    Triggers the end-to-end Python ML and Alert pipeline.
    This runs the scripts sequentially.
    """
    try:
        # Example: run the alerts generation script
        # You can add build_features.py and train_lightgbm.py here as well
        print("Starting generate_alerts.py...")
        result = subprocess.run(
            ["python", "generate_alerts.py"],
            capture_output=True,
            text=True,
            check=True
        )
        
        return {
            "success": True,
            "message": "Pipeline completed successfully",
            "logs": result.stdout
        }
    except subprocess.CalledProcessError as e:
        print("Pipeline Failed:", e.stderr)
        raise HTTPException(status_code=500, detail=f"Pipeline failed: {e.stderr}")

if __name__ == "__main__":
    import uvicorn
    # Run the server on port 8000
    uvicorn.run(app, host="0.0.0.0", port=8000)
