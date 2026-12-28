import uvicorn

if __name__ == "__main__":
    uvicorn.run("khanai.server:app", host="0.0.0.0", port=8000, reload=False)
