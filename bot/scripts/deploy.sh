#!/usr/bin/env bash
# Deploy MC-Bot (Task 8, Step 2-4) im AWS Learner Lab via CloudShell
set -euo pipefail
cd ~

REGION=us-east-1
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
ROLE=arn:aws:iam::${ACCOUNT}:role/LabRole
PUBLIC_KEY=d9fae56fc5f3e2ee232b4c8d7534c1b853c416b3233714b084da5802e28eee64

echo "== Account ${ACCOUNT}"

echo "== mc-worker"
aws lambda create-function --region $REGION \
  --function-name mc-worker --runtime nodejs24.x --role "$ROLE" \
  --handler src/worker.handler --zip-file fileb://bot.zip \
  --timeout 840 --memory-size 256 \
  --environment "Variables={LAUNCH_TEMPLATE_NAME=minecraft-server}" \
  --query FunctionArn --output text
aws lambda wait function-active-v2 --region $REGION --function-name mc-worker
aws lambda put-function-event-invoke-config --region $REGION \
  --function-name mc-worker --maximum-retry-attempts 0 --query MaximumRetryAttempts --output text

echo "== mc-interactions"
aws lambda create-function --region $REGION \
  --function-name mc-interactions --runtime nodejs24.x --role "$ROLE" \
  --handler src/interactions.handler --zip-file fileb://bot.zip \
  --timeout 10 --memory-size 512 \
  --environment "Variables={DISCORD_PUBLIC_KEY=${PUBLIC_KEY},WORKER_FUNCTION_NAME=mc-worker}" \
  --query FunctionArn --output text
aws lambda wait function-active-v2 --region $REGION --function-name mc-interactions

echo "== HTTP API"
API_ID=$(aws apigatewayv2 create-api --region $REGION --name mc-bot --protocol-type HTTP \
  --query ApiId --output text)
INTEGRATION_ID=$(aws apigatewayv2 create-integration --region $REGION --api-id "$API_ID" \
  --integration-type AWS_PROXY --payload-format-version 2.0 \
  --integration-uri "arn:aws:lambda:${REGION}:${ACCOUNT}:function:mc-interactions" \
  --query IntegrationId --output text)
aws apigatewayv2 create-route --region $REGION --api-id "$API_ID" \
  --route-key "POST /interactions" --target "integrations/${INTEGRATION_ID}" --query RouteKey --output text
aws apigatewayv2 create-stage --region $REGION --api-id "$API_ID" \
  --stage-name '$default' --auto-deploy --query StageName --output text
aws lambda add-permission --region $REGION --function-name mc-interactions \
  --statement-id apigw-invoke --action lambda:InvokeFunction \
  --principal apigateway.amazonaws.com \
  --source-arn "arn:aws:execute-api:${REGION}:${ACCOUNT}:${API_ID}/*/*/interactions" >/dev/null

ENDPOINT=$(aws apigatewayv2 get-api --region $REGION --api-id "$API_ID" --query ApiEndpoint --output text)
echo "== FERTIG"
echo "INTERACTIONS_URL=${ENDPOINT}/interactions"
