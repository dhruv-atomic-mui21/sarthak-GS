FROM python:3.12-slim

WORKDIR /app

# Copy requirements and install
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy proto and generate stubs
COPY proto/ ./proto/
RUN python -m grpc_tools.protoc --python_out=. --grpc_python_out=. -I. proto/spat.proto

# Copy app and tests
COPY app.py .
COPY test_app.py .

# Expose ports
EXPOSE 5000 50051

# Run the app
CMD ["python", "app.py"]
