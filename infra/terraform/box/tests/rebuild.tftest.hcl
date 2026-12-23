# terraform test: against a made-up AWS, so it needs no account and creates nothing.

mock_provider "aws" {}

variables {
  owner_public_key  = "ssh-rsa AAAAB3NzaC1yc2E= owner"
  deploy_public_key = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5 deploy"
}

run "first_server" {
  assert {
    condition     = length(split("\n", aws_lightsail_instance.app.user_data)) == 1 && length(aws_lightsail_instance.app.user_data) < 16384
    error_message = "The launch script must be one line, under 16 KB."
  }

  assert {
    condition     = toset([for p in aws_lightsail_instance_public_ports.app.port_info : p.to_port]) == toset([22, 80, 443])
    error_message = "Only 22, 80 and 443 are open."
  }
}

# What rebuild.yml does. The new server has the old one's name, so nothing but replace_triggered_by moves these two over.
run "rebuild" {
  plan_options {
    replace = [aws_lightsail_instance.app]
  }

  assert {
    condition     = output.made_together.server != run.first_server.made_together.server
    error_message = "The server was not replaced, so this test proves nothing."
  }

  assert {
    condition     = output.made_together.address != run.first_server.made_together.address
    error_message = "A rebuilt server would be left without the site's address."
  }

  assert {
    condition     = output.made_together.firewall != run.first_server.made_together.firewall
    error_message = "A rebuilt server would be left with Lightsail's own firewall."
  }
}

run "new_owner_key" {
  variables {
    owner_public_key = "ssh-rsa AAAAB3NzaC1yc2F= owner"
  }

  assert {
    condition     = output.made_together.server != run.rebuild.made_together.server
    error_message = "The owner's old key would still open the server."
  }
}

run "refuses_a_quote_in_a_key" {
  command = plan
  variables {
    deploy_public_key = "ssh-ed25519 AAAA' ; reboot '"
  }
  expect_failures = [var.deploy_public_key]
}
