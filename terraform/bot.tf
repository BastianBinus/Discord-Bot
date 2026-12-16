# Discord-Bot (Teil Bastian): zwei Lambdas und eine HTTP API.
# Ersetzt bot/scripts/deploy.sh. Code kommt aus ../bot/src.

variable "discord_public_key" {
  description = "Public Key der Discord-App (General Information, nicht geheim)"
  type        = string
  default     = "d9fae56fc5f3e2ee232b4c8d7534c1b853c416b3233714b084da5802e28eee64"
}

# Im Learner Lab duerfen keine eigenen Rollen erstellt werden
data "aws_iam_role" "lab" {
  name = "LabRole"
}

data "archive_file" "bot" {
  type        = "zip"
  source_dir  = "${path.module}/../bot/src"
  output_path = "${path.module}/build/bot.zip"
}

# Startet die Instanz und meldet IP/Status an Discord (laeuft bis ~14 Min.)
resource "aws_lambda_function" "worker" {
  function_name    = "mc-worker"
  role             = data.aws_iam_role.lab.arn
  runtime          = "nodejs24.x"
  handler          = "worker.handler"
  filename         = data.archive_file.bot.output_path
  source_code_hash = data.archive_file.bot.output_base64sha256
  timeout          = 840
  memory_size      = 256

  environment {
    variables = {
      LAUNCH_TEMPLATE_NAME = aws_launch_template.minecraft.name
    }
  }
}

# Bei Fehlern nicht wiederholen, sonst startet Lambda weitere Instanzen
resource "aws_lambda_function_event_invoke_config" "worker" {
  function_name          = aws_lambda_function.worker.function_name
  maximum_retry_attempts = 0
}

# Nimmt die Slash-Commands von Discord entgegen (Antwort innert 3 s)
resource "aws_lambda_function" "interactions" {
  function_name    = "mc-interactions"
  role             = data.aws_iam_role.lab.arn
  runtime          = "nodejs24.x"
  handler          = "interactions.handler"
  filename         = data.archive_file.bot.output_path
  source_code_hash = data.archive_file.bot.output_base64sha256
  timeout          = 10
  memory_size      = 512

  environment {
    variables = {
      DISCORD_PUBLIC_KEY   = var.discord_public_key
      WORKER_FUNCTION_NAME = aws_lambda_function.worker.function_name
    }
  }
}

resource "aws_apigatewayv2_api" "bot" {
  name          = "mc-bot"
  protocol_type = "HTTP"
}

resource "aws_apigatewayv2_integration" "interactions" {
  api_id                 = aws_apigatewayv2_api.bot.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.interactions.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "interactions" {
  api_id    = aws_apigatewayv2_api.bot.id
  route_key = "POST /interactions"
  target    = "integrations/${aws_apigatewayv2_integration.interactions.id}"
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.bot.id
  name        = "$default"
  auto_deploy = true
}

resource "aws_lambda_permission" "apigw" {
  statement_id  = "apigw-invoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.interactions.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.bot.execution_arn}/*/*/interactions"
}

output "discord_interactions_url" {
  description = "In Discord unter General Information > Interactions Endpoint URL eintragen"
  value       = "${aws_apigatewayv2_api.bot.api_endpoint}/interactions"
}
